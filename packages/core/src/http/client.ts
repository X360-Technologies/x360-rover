import fs from "node:fs";
import { Agent, ProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";
import type { HttpClientOptions, HttpResponseData, RedirectHop, TimingBreakdown } from "../types.js";
import type { PreparedRequest } from "./execute.js";
import { CookieJar } from "./cookies.js";
import { RoverError } from "../errors.js";
import { assertHttpUrl, assertPublicUrl } from "../security/ssrf.js";
import { buildDigestHeader } from "./digest.js";
import { ntlmChallenge, ntlmType3 } from "./ntlm.js";
import { redactHeaders } from "../security/redact.js";
import { createTimedConnect, timingStore } from "./timing.js";
import { explainTlsError } from "./tls-error.js";

const defaultJar = new CookieJar();
const dispatchers = new Map<string, Dispatcher>();
let insecureWarned = false;

export async function closeDispatchers(): Promise<void> {
  const open = [...dispatchers.values()];
  dispatchers.clear();
  await Promise.all(open.map((dispatcher) => dispatcher.close()));
}

export function resetCookieJar(): void {
  defaultJar.clear();
}

export async function sendPrepared(
  prepared: PreparedRequest,
  options: HttpClientOptions = {},
  jar: CookieJar = defaultJar,
): Promise<HttpResponseData> {
  if (options.tls?.insecure && !insecureWarned) {
    insecureWarned = true;
    console.error("WARNING: TLS certificate verification is disabled. Traffic can be intercepted. Use this only for a trusted local environment.");
  }
  const marks: TimingBreakdown = { totalMs: 0 };
  return timingStore.run(marks, () => sendPreparedTimed(prepared, options, jar, marks));
}

async function sendPreparedTimed(
  prepared: PreparedRequest,
  options: HttpClientOptions,
  jar: CookieJar,
  marks: TimingBreakdown,
): Promise<HttpResponseData> {
  const timeoutMs = prepared.timeoutMs;
  const follow = options.followRedirects !== false;
  const maxRedirects = options.maxRedirects ?? 10;
  const started = Date.now();
  let url = prepared.url;
  let method = prepared.method;
  let body = prepared.body;
  let redirected = false;
  let hops = 0;
  let digestRetried = false;
  let ntlmRetried = false;
  const redirects: RedirectHop[] = [];
  const origin = new URL(prepared.url).origin;

  while (true) {
    if (options.signal?.aborted) throw new RoverError("X360_CANCELLED", "Request cancelled");
    assertHttpUrl(url);
    if (options.ssrfGuard) await assertPublicUrl(url, Boolean(options.allowPrivateNetwork));

    const headers = { ...prepared.headers };
    assertHeaderValues(headers);
    if (new URL(url).origin !== origin) {
      stripAuth(headers);
    }
    if (options.cookies !== false) {
      const cookie = jar.header();
      if (cookie && !hasHeader(headers, "cookie")) headers.Cookie = cookie;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const hopStarted = Date.now();
    try {
      const dispatcher = createDispatcher(url, options);
      const res = await undiciFetch(url, {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : (body as never),
        signal: controller.signal,
        redirect: "manual",
        dispatcher,
      });
      const ttfbMs = Date.now() - hopStarted;

      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      if (options.cookies !== false) jar.storeFromHeaders(responseHeaders);

      if (
        prepared.digest &&
        !digestRetried &&
        res.status === 401 &&
        /digest/i.test(responseHeaders["www-authenticate"] || "")
      ) {
        digestRetried = true;
        const header = buildDigestHeader(
          responseHeaders["www-authenticate"],
          method,
          url,
          prepared.digest.username,
          prepared.digest.password,
          typeof prepared.body === "string" ? prepared.body : "",
        );
        if (header) prepared.headers.Authorization = header;
        continue;
      }

      if (
        prepared.ntlm &&
        !ntlmRetried &&
        res.status === 401 &&
        ntlmChallenge(responseHeaders["www-authenticate"] || "")
      ) {
        ntlmRetried = true;
        prepared.headers.Authorization = `NTLM ${ntlmType3(
          responseHeaders["www-authenticate"],
          prepared.ntlm.username,
          prepared.ntlm.password,
          prepared.ntlm.domain,
          prepared.ntlm.workstation,
        )}`;
        continue;
      }

      if (follow && isRedirect(res.status) && responseHeaders.location) {
        hops += 1;
        if (hops > maxRedirects) {
          throw new RoverError("X360_REDIRECT", `Exceeded max redirects (${maxRedirects})`);
        }
        redirected = true;
        const next = new URL(responseHeaders.location, url).toString();
        redirects.push({ url, status: res.status, location: next });
        url = next;
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method !== "GET" && method !== "HEAD")) {
          method = "GET";
          body = undefined;
        }
        continue;
      }

      const buf = Buffer.from(await res.arrayBuffer());
      const downloadMs = Date.now() - hopStarted - ttfbMs;
      const binary = isBinary(responseHeaders["content-type"], buf);
      const bodyText = binary ? buf.toString("utf8") : decodeBody(buf);
      let bodyJson: unknown;
      const ct = responseHeaders["content-type"] || "";
      if (!binary && (ct.includes("json") || looksLikeJson(bodyText))) {
        try {
          bodyJson = JSON.parse(bodyText);
        } catch {
          bodyJson = undefined;
        }
      }
      const timings: TimingBreakdown = {
        dnsMs: marks.dnsMs,
        connectMs: marks.connectMs,
        tlsMs: marks.tlsMs,
        ttfbMs,
        downloadMs: Math.max(0, downloadMs),
        totalMs: Date.now() - started,
      };
      return {
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
        bodyText: res.status === 204 || res.status === 304 ? "" : bodyText,
        bodyJson,
        bodyBase64: buf.toString("base64"),
        binary,
        timeMs: Date.now() - started,
        sizeBytes: buf.byteLength,
        redirected,
        url,
        httpVersion: options.http2 ? "h2-or-http/1.1" : "http/1.1",
        timeline: {
          resolvedUrl: url,
          requestHeaders: redactHeaders(headers),
          redirects,
          tls: url.startsWith("https:")
            ? { authorized: !options.tls?.insecure, servername: new URL(url).hostname, protocol: "TLS" }
            : undefined,
          timings,
        },
      };
    } catch (err) {
      if (options.signal?.aborted) throw new RoverError("X360_CANCELLED", "Request cancelled");
      throw wrapHttpError(err, timeoutMs);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }
  }
}

function selectTls(url: string, tls: NonNullable<HttpClientOptions["tls"]>): NonNullable<HttpClientOptions["tls"]> {
  const host = new URL(url).hostname;
  const match = tls.hosts?.[host];
  return match ? { ...tls, ...match } : tls;
}

function assertHeaderValues(headers: Record<string, string>): void {
  for (const [name, value] of Object.entries(headers)) {
    for (let i = 0; i < value.length; i++) {
      if (value.charCodeAt(i) > 255) {
        throw new RoverError("X360_CONFIG", `Header ${name} contains a character that HTTP headers cannot send. Fix: percent-encode the value or use only Latin-1 characters.`);
      }
    }
  }
}

function stripAuth(headers: Record<string, string>): void {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (lower === "authorization" || lower === "cookie" || lower === "proxy-authorization") {
      delete headers[key];
    }
  }
}

function createDispatcher(url: string, options: HttpClientOptions): Dispatcher {
  const tls = selectTls(url, options.tls || {});
  const proxy = resolveProxy(url, options);
  const key = JSON.stringify({
    proxy: proxy || "",
    http2: Boolean(options.http2),
    insecure: Boolean(tls.insecure),
    caFile: tls.caFile || "",
    certFile: tls.certFile || "",
    keyFile: tls.keyFile || "",
    pfxFile: tls.pfxFile || "",
    passphrase: tls.passphrase ? "set" : "",
  });
  const cached = dispatchers.get(key);
  if (cached) return cached;

  const connect: Record<string, unknown> = {
    rejectUnauthorized: tls.insecure ? false : true,
  };
  if (tls.caFile) connect.ca = fs.readFileSync(tls.caFile);
  if (tls.certFile) connect.cert = fs.readFileSync(tls.certFile);
  if (tls.keyFile) connect.key = fs.readFileSync(tls.keyFile);
  if (tls.pfxFile) connect.pfx = fs.readFileSync(tls.pfxFile);
  if (tls.passphrase) connect.passphrase = tls.passphrase;
  if (!proxy) connect.connect = undefined;

  const dispatcher = proxy
    ? new ProxyAgent({
        uri: proxy,
        requestTls: connect,
        proxyTls: connect,
      })
    : new Agent({
        connect: createTimedConnect({
          rejectUnauthorized: tls.insecure ? false : true,
          ca: tls.caFile ? fs.readFileSync(tls.caFile) : undefined,
          cert: tls.certFile ? fs.readFileSync(tls.certFile) : undefined,
          key: tls.keyFile ? fs.readFileSync(tls.keyFile) : undefined,
          pfx: tls.pfxFile ? fs.readFileSync(tls.pfxFile) : undefined,
          passphrase: tls.passphrase,
        }),
        allowH2: Boolean(options.http2),
      });
  dispatchers.set(key, dispatcher);
  return dispatcher;
}

export function resolveProxy(url: string, options: HttpClientOptions = {}): string | undefined {
  const parsed = new URL(url);
  const noProxy = options.noProxy ?? process.env.NO_PROXY ?? process.env.no_proxy ?? "";
  if (matchesNoProxy(parsed.hostname, noProxy)) return undefined;
  if (options.proxyUrl) return options.proxyUrl;
  if (parsed.protocol === "https:") {
    return process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  }
  return process.env.HTTP_PROXY || process.env.http_proxy;
}

function matchesNoProxy(hostname: string, noProxy: string): boolean {
  if (!noProxy) return false;
  return noProxy.split(",").map((s) => s.trim()).filter(Boolean).some((entry) => {
    if (entry === "*") return true;
    if (entry.startsWith(".")) return hostname.endsWith(entry) || hostname === entry.slice(1);
    return hostname === entry || hostname.endsWith(`.${entry}`);
  });
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((k) => k.toLowerCase() === name.toLowerCase());
}

function decodeBody(buf: Buffer): string {
  return buf.toString("utf8");
}

function isBinary(contentType: string | undefined, buf: Buffer): boolean {
  if (contentType && /^(image|audio|video|application\/octet-stream|application\/pdf)/i.test(contentType)) {
    return true;
  }
  const sample = buf.subarray(0, Math.min(buf.length, 64));
  return sample.includes(0);
}

function looksLikeJson(text: string): boolean {
  const t = text.trim();
  return (t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"));
}

function wrapHttpError(err: unknown, timeoutMs: number): Error {
  if (err instanceof RoverError) return err;
  const error = err as Error & { cause?: { code?: string }; code?: string };
  if (error.name === "AbortError") return new RoverError("X360_TIMEOUT", `Request timed out after ${timeoutMs}ms`);
  const code = error.code || error.cause?.code;
  if (code === "ENOTFOUND") return new RoverError("X360_DNS", `DNS lookup failed: ${error.message}`);
  if (code === "ECONNREFUSED") return new RoverError("X360_CONN_REFUSED", `Connection refused: ${error.message}`);
  if (
    code === "CERT_HAS_EXPIRED" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    code === "ERR_OSSL_X509_KEY_VALUES_MISMATCH" ||
    code === "ERR_OSSL_BAD_DECRYPT" ||
    error.message?.includes("certificate") ||
    error.message?.includes("SSL") ||
    error.message?.includes("TLS") ||
    error.message?.includes("key values mismatch") ||
    error.message?.includes("bad decrypt")
  ) {
    return explainTlsError(error.cause instanceof Error ? error.cause : error);
  }
  const cause = error.cause instanceof Error ? error.cause.message : "";
  if (cause) return new RoverError("X360_NETWORK", `${error.message}: ${cause}`);
  return error instanceof Error ? error : new RoverError("X360_NETWORK", String(err));
}

import fs from "node:fs";
import { Agent, ProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";
import type { HttpClientOptions, HttpResponseData } from "../types.js";
import type { PreparedRequest } from "./execute.js";
import { CookieJar } from "./cookies.js";

const defaultJar = new CookieJar();

export function resetCookieJar(): void {
  defaultJar.clear();
}

export async function sendPrepared(
  prepared: PreparedRequest,
  options: HttpClientOptions = {},
  jar: CookieJar = defaultJar,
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

  while (true) {
    const headers = { ...prepared.headers };
    if (options.cookies !== false) {
      const cookie = jar.header();
      if (cookie && !hasHeader(headers, "cookie")) headers.Cookie = cookie;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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

      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      if (options.cookies !== false) jar.storeFromHeaders(responseHeaders);

      if (follow && isRedirect(res.status) && responseHeaders.location) {
        hops += 1;
        if (hops > maxRedirects) {
          throw new Error(`Exceeded max redirects (${maxRedirects})`);
        }
        redirected = true;
        url = new URL(responseHeaders.location, url).toString();
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method !== "GET" && method !== "HEAD")) {
          method = "GET";
          body = undefined;
        }
        continue;
      }

      const buf = Buffer.from(await res.arrayBuffer());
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
      };
    } catch (err) {
      throw wrapHttpError(err, timeoutMs);
    } finally {
      clearTimeout(timer);
    }
  }
}

function createDispatcher(url: string, options: HttpClientOptions): Dispatcher {
  const tls = options.tls || {};
  const connect: Record<string, unknown> = {
    rejectUnauthorized: tls.insecure ? false : true,
  };
  if (tls.caFile) connect.ca = fs.readFileSync(tls.caFile);
  if (tls.certFile) connect.cert = fs.readFileSync(tls.certFile);
  if (tls.keyFile) connect.key = fs.readFileSync(tls.keyFile);

  const proxy = resolveProxy(url, options);
  if (proxy) {
    return new ProxyAgent({
      uri: proxy,
      requestTls: connect,
      proxyTls: connect,
    });
  }
  return new Agent({
    connect,
    allowH2: Boolean(options.http2),
  });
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
  const error = err as Error & { cause?: { code?: string }; code?: string };
  if (error.name === "AbortError") return new Error(`Request timed out after ${timeoutMs}ms`);
  const code = error.code || error.cause?.code;
  if (code === "ENOTFOUND") return new Error(`DNS lookup failed: ${error.message}`);
  if (code === "ECONNREFUSED") return new Error(`Connection refused: ${error.message}`);
  if (code === "CERT_HAS_EXPIRED" || code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" || code === "DEPTH_ZERO_SELF_SIGNED_CERT" || code === "ERR_TLS_CERT_ALTNAME_INVALID") {
    return new Error(`TLS error: ${error.message}`);
  }
  if (error.message?.includes("certificate") || error.message?.includes("SSL") || error.message?.includes("TLS")) {
    return new Error(`TLS error: ${error.message}`);
  }
  const cause = error.cause instanceof Error ? error.cause.message : "";
  if (cause) return new Error(`${error.message}: ${cause}`);
  return error instanceof Error ? error : new Error(String(err));
}

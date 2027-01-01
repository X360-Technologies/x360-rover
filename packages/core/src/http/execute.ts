import fs from "node:fs";
import path from "node:path";
import type { AuthConfig, KeyValue, RequestConfig } from "../types.js";
import { interpolate, type ResolveContext } from "../vars/resolve.js";
import { applyAuth } from "./auth.js";
import { safeJoin } from "../security/paths.js";
import { RoverError } from "../errors.js";

export interface PreparedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: BodyInit | Buffer;
  timeoutMs: number;
  digest?: { username: string; password: string };
  ntlm?: { username: string; password: string; domain?: string; workstation?: string };
}

function enabledPairs(items: KeyValue[] | undefined): KeyValue[] {
  return (items || []).filter((i) => i.enabled !== false && i.name);
}

export async function prepareRequest(
  request: RequestConfig,
  ctx: ResolveContext,
  inherited: { headers?: KeyValue[]; auth?: AuthConfig; baseUrl?: string },
  collectionDir: string,
  timeoutMs?: number,
): Promise<PreparedRequest> {
  let urlText = interpolate(request.url || "", ctx);
  const baseUrl = inherited.baseUrl ? interpolate(inherited.baseUrl, ctx) : "";
  if (baseUrl && urlText && !/^(https?|wss?|grpcs?):\/\//i.test(urlText)) {
    urlText = `${baseUrl.replace(/\/$/, "")}/${urlText.replace(/^\//, "")}`;
  }
  if (request.protocol === "grpc" && urlText && !/^[a-z][a-z0-9+.-]*:\/\//i.test(urlText)) {
    urlText = `grpc://${urlText}`;
  }
  const url = new URL(urlText);

  for (const param of enabledPairs(request.params)) {
    url.searchParams.set(interpolate(param.name, ctx), interpolate(param.value || "", ctx));
  }

  const headers: Record<string, string> = {};
  for (const h of enabledPairs(inherited.headers)) {
    headers[interpolate(h.name, ctx)] = interpolate(h.value || "", ctx);
  }
  for (const h of enabledPairs(request.headers)) {
    headers[interpolate(h.name, ctx)] = interpolate(h.value || "", ctx);
  }

  const auth =
    !request.auth || request.auth.type === "inherit" ? inherited.auth : request.auth;

  const body = buildBody(request, ctx, headers, collectionDir);
  await applyAuth(auth, headers, url, ctx, {
    method: request.method || "GET",
    body: typeof body === "string" ? body : "",
  });
  if (auth?.type === "ntlm" && !headers.Authorization) {
    const { ntlmAuthorization } = await import("./auth.js");
    headers.Authorization = ntlmAuthorization();
  }

  const digest =
    auth?.type === "digest"
      ? {
          username: interpolate(auth.username || "", ctx),
          password: interpolate(auth.password || "", ctx),
        }
      : undefined;
  const ntlm =
    auth?.type === "ntlm"
      ? {
          username: interpolate(auth.ntlm?.username || auth.username || "", ctx),
          password: interpolate(auth.ntlm?.password || auth.password || "", ctx),
          domain: auth.ntlm?.domain ? interpolate(auth.ntlm.domain, ctx) : undefined,
          workstation: auth.ntlm?.workstation ? interpolate(auth.ntlm.workstation, ctx) : undefined,
        }
      : undefined;

  return {
    method: request.method || "GET",
    url: url.toString(),
    headers,
    body,
    timeoutMs: request.timeoutMs || timeoutMs || 30000,
    digest,
    ntlm,
  };
}

function buildBody(
  request: RequestConfig,
  ctx: ResolveContext,
  headers: Record<string, string>,
  collectionDir: string,
): BodyInit | undefined {
  const body = request.body;
  if (!body || body.type === "none" || request.method === "GET" || request.method === "HEAD") {
    return undefined;
  }

  if (body.type === "json") {
    if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
    return interpolate(body.json || "", ctx);
  }

  if (body.type === "raw") {
    if (body.rawContentType && !hasHeader(headers, "content-type")) {
      headers["Content-Type"] = interpolate(body.rawContentType, ctx);
    }
    return interpolate(body.raw || "", ctx);
  }

  if (body.type === "form") {
    if (!hasHeader(headers, "content-type")) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
    const params = new URLSearchParams();
    for (const field of enabledPairs(body.form)) {
      params.set(interpolate(field.name, ctx), interpolate(field.value || "", ctx));
    }
    return params.toString();
  }

  if (body.type === "multipart") {
    const boundary = `----X360Rover${Date.now().toString(16)}`;
    const chunks: Buffer[] = [];
    for (const field of body.multipart || []) {
      if (field.enabled === false || !field.name) continue;
      const name = interpolate(field.name, ctx);
      chunks.push(Buffer.from(`--${boundary}\r\n`));
      if (field.type === "file" && field.src) {
        const src = interpolate(field.src, ctx);
        const filePath = path.isAbsolute(src) ? src : safeJoin(collectionDir, src);
        if (!fs.existsSync(filePath)) {
          throw new RoverError("X360_FILE", `Upload file not found: ${src}`);
        }
        const buf = fs.readFileSync(filePath);
        chunks.push(
          Buffer.from(
            `Content-Disposition: form-data; name="${name}"; filename="${path.basename(filePath)}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
          ),
        );
        chunks.push(buf);
        chunks.push(Buffer.from("\r\n"));
      } else {
        chunks.push(Buffer.from(`Content-Disposition: form-data; name="${name}"\r\n\r\n${interpolate(field.value || "", ctx)}\r\n`));
      }
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    if (!hasHeader(headers, "content-type")) {
      headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;
    }
    return Buffer.concat(chunks);
  }

  if (body.type === "graphql") {
    if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
    const query = interpolate(body.graphql?.query || "", ctx);
    let variables: unknown = undefined;
    const rawVars = body.graphql?.variables ? interpolate(body.graphql.variables, ctx) : "";
    if (rawVars.trim()) {
      variables = JSON.parse(rawVars);
    }
    return JSON.stringify({ query, variables });
  }

  return undefined;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((k) => k.toLowerCase() === name.toLowerCase());
}

export { sendPrepared } from "./client.js";

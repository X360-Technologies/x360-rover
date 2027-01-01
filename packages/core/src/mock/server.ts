import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import { randomInt } from "node:crypto";
import type { LoadedCollection } from "../types.js";

export interface MockOptions {
  port?: number;
  host?: string;
  delayMs?: number;
  errorRate?: number;
  cors?: boolean;
  https?: { key: string; cert: string };
}

export interface MockHandle {
  port: number;
  host: string;
  url: string;
  log: Array<{ method: string; url: string; status: number }>;
  close: () => Promise<void>;
}

export interface MockRoute {
  method: string;
  path: string;
  status: number;
  headers?: Record<string, string>;
  body: string;
}

export function routesFromCollection(collection: LoadedCollection): MockRoute[] {
  return collection.requests.map((request) => ({
    method: request.data.request.method,
    path: pathOf(request.data.request.url),
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: request.data.name, ok: true }),
  }));
}

export function routesFromOpenApi(doc: {
  paths?: Record<string, Record<string, { responses?: Record<string, { description?: string; content?: Record<string, { example?: unknown; schema?: { example?: unknown; type?: string } }> }> }>>;
}): MockRoute[] {
  const routes: MockRoute[] = [];
  for (const [path, methods] of Object.entries(doc.paths || {})) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!["get", "post", "put", "patch", "delete", "head", "options"].includes(method)) continue;
      const responses = operation.responses || {};
      const status = Number(Object.keys(responses).find((code) => code.startsWith("2")) || "200");
      const response = responses[String(status)] || responses.default;
      const example = response?.content?.["application/json"]?.example ?? exampleFromSchema(response?.content?.["application/json"]?.schema);
      routes.push({
        method: method.toUpperCase(),
        path: path.replace(/\{([^}]+)\}/g, ":$1"),
        status,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(example ?? { description: response?.description || "ok" }),
      });
    }
  }
  return routes;
}

export async function startMockServer(routes: MockRoute[], options: MockOptions = {}): Promise<MockHandle> {
  const host = options.host || "127.0.0.1";
  const log: MockHandle["log"] = [];
  const handler = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || host}`);
    if (options.cors) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "*");
      res.setHeader("Access-Control-Allow-Methods", "*");
    }
    if (req.method === "OPTIONS" && options.cors) {
      res.statusCode = 204;
      res.end();
      return;
    }
    const finish = () => {
      if (options.errorRate && randomInt(0, 1_000_000) < options.errorRate * 1_000_000) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "simulated" }));
        log.push({ method: req.method || "GET", url: url.pathname, status: 500 });
        return;
      }
      const route = routes.find((item) => item.method === (req.method || "GET") && matchPath(item.path, url.pathname));
      if (!route) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "no mock route" }));
        log.push({ method: req.method || "GET", url: url.pathname, status: 404 });
        return;
      }
      res.statusCode = route.status;
      for (const [key, value] of Object.entries(route.headers || {})) res.setHeader(key, value);
      const params = matchPath(route.path, url.pathname) || {};
      res.end(renderTemplate(route.body, params, url));
      log.push({ method: req.method || "GET", url: url.pathname, status: route.status });
    };
    if (options.delayMs) setTimeout(finish, options.delayMs);
    else finish();
  };
  const server = options.https
    ? https.createServer({ key: fs.readFileSync(options.https.key), cert: fs.readFileSync(options.https.cert) }, handler)
    : http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(options.port || 0, host, () => resolve()));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port || 0;
  return {
    port,
    host,
    url: `${options.https ? "https" : "http"}://${host}:${port}`,
    log,
    close: () => closeMockServer(server),
  };
}

function closeMockServer(server: http.Server | https.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.closeIdleConnections();
    server.closeAllConnections();
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function pathOf(url: string): string {
  try {
    return new URL(url, "http://mock.local").pathname;
  } catch {
    return url.split("?")[0] || "/";
  }
}

function matchPath(pattern: string, actual: string): Record<string, string> | undefined {
  const expected = pattern.split("/").filter(Boolean);
  const got = actual.split("/").filter(Boolean);
  if (expected.length !== got.length) return undefined;
  const params: Record<string, string> = {};
  for (let i = 0; i < expected.length; i++) {
    const token = expected[i];
    if (token.startsWith("{") && token.endsWith("}")) params[token.slice(1, -1)] = decodeURIComponent(got[i]);
    else if (token.startsWith(":")) params[token.slice(1)] = decodeURIComponent(got[i]);
    else if (token !== got[i]) return undefined;
  }
  return params;
}

function renderTemplate(body: string, params: Record<string, string>, url: URL): string {
  let out = "";
  let cursor = 0;
  while (cursor < body.length) {
    const start = body.indexOf("{{", cursor);
    if (start < 0) return out + body.slice(cursor);
    const end = body.indexOf("}}", start + 2);
    if (end < 0) return out + body.slice(cursor);
    out += body.slice(cursor, start);
    const name = body.slice(start + 2, end).trim();
    if (name.startsWith("params.")) out += params[name.slice(7)] || "";
    else if (name.startsWith("query.")) out += url.searchParams.get(name.slice(6)) || "";
    else out += params[name] || "";
    cursor = end + 2;
  }
  return out;
}

function exampleFromSchema(schema?: { example?: unknown; type?: string }): unknown {
  if (!schema) return {};
  if (schema.example !== undefined) return schema.example;
  if (schema.type === "array") return [];
  if (schema.type === "string") return "string";
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return true;
  return {};
}

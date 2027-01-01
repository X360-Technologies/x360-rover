import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { AuthConfig, HttpMethod, KeyValue, RequestFile } from "../types.js";
import { saveCollection, saveRequest } from "../format/yaml.js";

type OpenApiDoc = {
  openapi?: string;
  swagger?: string;
  info?: { title?: string };
  host?: string;
  basePath?: string;
  schemes?: string[];
  servers?: Array<{ url: string }>;
  paths?: Record<string, Record<string, OpenApiOperation>>;
  security?: Array<Record<string, string[]>>;
  components?: { securitySchemes?: Record<string, OpenApiScheme> };
  securityDefinitions?: Record<string, OpenApiScheme>;
};

type OpenApiScheme = {
  type?: string;
  scheme?: string;
  in?: string;
  name?: string;
  flows?: { clientCredentials?: { tokenUrl?: string; scopes?: Record<string, string> }; authorizationCode?: { authorizationUrl?: string; tokenUrl?: string } };
  tokenUrl?: string;
  authorizationUrl?: string;
  flow?: string;
};

type OpenApiOperation = {
  operationId?: string;
  summary?: string;
  tags?: string[];
  parameters?: Array<{
    name: string;
    in: string;
    required?: boolean;
    schema?: { type?: string; example?: unknown; default?: unknown };
    example?: unknown;
    default?: unknown;
    type?: string;
  }>;
  requestBody?: {
    content?: Record<string, { schema?: unknown; example?: unknown }>;
  };
  security?: Array<Record<string, string[]>>;
};

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

export function importOpenApi(filePath: string, destDir: string): void {
  const text = fs.readFileSync(filePath, "utf8");
  const doc = dereference(filePath.endsWith(".json") ? JSON.parse(text) : YAML.parse(text)) as OpenApiDoc;
  if (!doc.openapi && !doc.swagger) {
    throw new Error("File is not an OpenAPI/Swagger document");
  }
  fs.mkdirSync(destDir, { recursive: true });
  const baseUrl = resolveBaseUrl(doc);
  const variables: Record<string, string> = {};
  let seq = 1;
  for (const [route, ops] of Object.entries(doc.paths || {})) {
    for (const method of METHODS) {
      const op = ops[method];
      if (!op) continue;
      const tag = op.tags?.[0] || "default";
      const folder = path.join(destDir, sanitize(tag));
      fs.mkdirSync(folder, { recursive: true });
      const name = `${op.summary || op.operationId || `${method.toUpperCase()} ${route}`} (${method.toUpperCase()} ${route})`;
      const file = path.join(folder, `${String(seq).padStart(3, "0")}-${sanitize(name)}.x360.yaml`);
      const request = operationToRequest(doc, name, seq, method, route, op);
      for (const param of op.parameters || []) {
        if (param.in === "path" && !(param.name in variables)) variables[param.name] = parameterValue(param);
      }
      saveRequest(file, request);
      seq += 1;
    }
  }
  saveCollection(destDir, {
    kind: "collection",
    name: doc.info?.title || path.basename(filePath),
    version: 1,
    baseUrl,
    variables,
  });
}

function resolveBaseUrl(doc: OpenApiDoc): string {
  if (doc.servers?.[0]?.url) {
    const server = doc.servers[0].url;
    if (server.startsWith("/")) return `{{baseUrl}}${server}`;
    return server;
  }
  if (doc.host) {
    const scheme = doc.schemes?.[0] || "https";
    return `${scheme}://${doc.host}${doc.basePath || ""}`;
  }
  return "{{baseUrl}}";
}

function openApiAuth(doc: OpenApiDoc, op: OpenApiOperation): AuthConfig | undefined {
  const requirement = (op.security || doc.security || [])[0];
  if (!requirement) return undefined;
  const name = Object.keys(requirement)[0];
  const scheme = doc.components?.securitySchemes?.[name] || doc.securityDefinitions?.[name];
  if (!scheme) return { type: "inherit" };
  if (scheme.type === "http" && scheme.scheme === "bearer") return { type: "bearer", token: "{{token}}" };
  if (scheme.type === "http" && scheme.scheme === "basic") return { type: "basic", username: "{{username}}", password: "{{password}}" };
  if (scheme.type === "http" && scheme.scheme === "digest") return { type: "digest", username: "{{username}}", password: "{{password}}" };
  if (scheme.type === "apiKey") return { type: "apikey", key: scheme.name || "X-API-Key", value: "{{apiKey}}", in: scheme.in === "query" ? "query" : scheme.in === "cookie" ? "cookie" : "header" };
  if (scheme.type === "oauth2") {
    if (scheme.flow === "implicit" || (!scheme.flows?.clientCredentials && !scheme.flows?.authorizationCode && scheme.authorizationUrl && !scheme.tokenUrl)) {
      return { type: "bearer", token: "{{token}}" };
    }
    const flow = scheme.flows?.authorizationCode || scheme.flows?.clientCredentials;
    const grantType = scheme.flows?.authorizationCode || scheme.flow === "accessCode"
      ? "authorization_code"
      : scheme.flow === "password"
        ? "password"
        : "client_credentials";
    return {
      type: "oauth2",
      oauth2: {
        grantType,
        accessTokenUrl: flow?.tokenUrl || scheme.tokenUrl || "",
        authorizationUrl: scheme.flows?.authorizationCode?.authorizationUrl || scheme.authorizationUrl,
        clientId: "{{clientId}}",
        clientSecret: "{{clientSecret}}",
        scope: Object.keys(scheme.flows?.clientCredentials?.scopes || {}).join(" ") || undefined,
      },
    };
  }
  if (scheme.type === "openIdConnect") return { type: "oauth2", oauth2: { grantType: "authorization_code", accessTokenUrl: "", clientId: "{{clientId}}", clientSecret: "", discoveryUrl: (scheme as { openIdConnectUrl?: string }).openIdConnectUrl } };
  return { type: "inherit" };
}

function operationToRequest(
  doc: OpenApiDoc,
  name: string,
  seq: number,
  method: string,
  route: string,
  op: OpenApiOperation,
): RequestFile {
  const params: KeyValue[] = [];
  const headers: KeyValue[] = [];
  let url = route.replace(/\{([^}]+)\}/g, "{{$1}}");
  for (const p of op.parameters || []) {
    const example = parameterValue(p);
    if (p.in === "query") {
      params.push({ name: p.name, value: example, enabled: Boolean(p.required) });
    } else if (p.in === "header") {
      headers.push({ name: p.name, value: example, enabled: Boolean(p.required) });
    }
  }

  const request: RequestFile = {
    kind: "request",
    name,
    seq,
    tags: op.tags,
    request: {
      method: method.toUpperCase() as HttpMethod,
      url,
      params,
      headers,
      auth: openApiAuth(doc, op) || { type: "inherit" },
      body: { type: "none" },
    },
    tests: [{ name: "status is success", expression: "res.status >= 200 && res.status < 300" }],
  };

  const jsonContent = op.requestBody?.content?.["application/json"];
  if (jsonContent) {
    const example = jsonContent.example ?? {};
    request.request.body = { type: "json", json: JSON.stringify(example, null, 2) };
  } else {
    const bodyParam = (op.parameters || []).find((param) => param.in === "body");
    if (bodyParam) {
      const example = bodyParam.example ?? bodyParam.schema?.example ?? {};
      request.request.body = { type: "json", json: JSON.stringify(example, null, 2) };
      headers.push({ name: "Content-Type", value: "application/json", enabled: true });
      request.request.headers = headers;
    }
    const form = (op.parameters || []).filter((param) => param.in === "formData");
    if (form.length) {
      request.request.body = {
        type: "form",
        form: form.map((param) => ({ name: param.name, value: parameterValue(param), enabled: true })),
      };
    }
  }
  return request;
}

function parameterValue(param: { name: string; example?: unknown; default?: unknown; type?: string; schema?: { type?: string; example?: unknown; default?: unknown } }): string {
  const raw = param.example ?? param.default ?? param.schema?.example ?? param.schema?.default;
  if (raw !== undefined && raw !== "") return String(raw);
  const type = param.type || param.schema?.type;
  if (type === "integer" || type === "number") return "1";
  return param.name;
}

function sanitize(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").replace(/\s+/g, "-").slice(0, 80) || "item";
}

function dereference(doc: unknown): unknown {
  const root = doc as Record<string, unknown>;
  const seen = new Set<unknown>();
  const walk = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node;
    if (seen.has(node)) return node;
    seen.add(node);
    if (Array.isArray(node)) return node.map(walk);
    const obj = node as Record<string, unknown>;
    if (typeof obj.$ref === "string" && obj.$ref.startsWith("#/")) {
      const resolved = resolveRef(root, obj.$ref);
      return walk(resolved);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = walk(v);
    return out;
  };
  return walk(root);
}

function resolveRef(root: Record<string, unknown>, ref: string): unknown {
  const parts = ref.slice(2).split("/").map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~"));
  let current: unknown = root;
  for (const part of parts) {
    if (!current || typeof current !== "object") return {};
    current = (current as Record<string, unknown>)[part];
  }
  return current ?? {};
}

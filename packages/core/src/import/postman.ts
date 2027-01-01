import fs from "node:fs";
import path from "node:path";
import type { AuthConfig, HttpMethod, KeyValue, RequestFile } from "../types.js";
import { saveCollection, saveEnvironment, saveRequest } from "../format/yaml.js";

interface PostmanCollection {
  info?: { name?: string };
  item?: PostmanItem[];
  auth?: PostmanAuth;
  variable?: Array<{ key: string; value?: string }>;
}

interface PostmanItem {
  name?: string;
  item?: PostmanItem[];
  request?: PostmanRequest | string;
  event?: Array<{ listen?: string; script?: { exec?: string[] | string } }>;
}

interface PostmanRequest {
  method?: string;
  url?: string | { raw?: string; protocol?: string; host?: string | string[]; port?: string; path?: string | string[]; query?: Array<{ key: string; value?: string; disabled?: boolean }> };
  header?: Array<{ key: string; value?: string; disabled?: boolean }> | string;
  body?: {
    mode?: string;
    raw?: string;
    urlencoded?: Array<{ key: string; value?: string; disabled?: boolean }>;
    formdata?: Array<{ key: string; value?: string; type?: string; src?: string; disabled?: boolean }>;
    graphql?: { query?: string; variables?: string };
  };
  auth?: PostmanAuth;
}

interface PostmanAuth {
  type?: string;
  bearer?: Array<{ key: string; value?: string }> | Record<string, string>;
  basic?: Array<{ key: string; value?: string }> | Record<string, string>;
  apikey?: Array<{ key: string; value?: string }> | Record<string, string>;
  digest?: Array<{ key: string; value?: string }> | Record<string, string>;
  oauth1?: Array<{ key: string; value?: string }> | Record<string, string>;
  oauth2?: Array<{ key: string; value?: string }> | Record<string, string>;
  awsv4?: Array<{ key: string; value?: string }> | Record<string, string>;
  ntlm?: Array<{ key: string; value?: string }> | Record<string, string>;
  hawk?: Array<{ key: string; value?: string }> | Record<string, string>;
}

interface PostmanEnvironment {
  name?: string;
  values?: Array<{ key: string; value?: string; enabled?: boolean; type?: string }>;
}

export function importPostmanCollection(filePath: string, destDir: string): void {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as PostmanCollection;
  fs.mkdirSync(destDir, { recursive: true });
  const variables: Record<string, string> = {};
  for (const v of raw.variable || []) {
    if (v.key) variables[v.key] = v.value || "";
  }
  saveCollection(destDir, {
    kind: "collection",
    name: raw.info?.name || path.basename(filePath, ".json"),
    version: 1,
    auth: convertAuth(raw.auth),
    variables,
  });
  writeItems(raw.item || [], destDir, 1);
  writeImportedWorkflow(destDir, raw.info?.name || "Imported workflow");
}

function writeImportedWorkflow(destDir: string, name: string): void {
  const steps: Array<{ name: string; request: string }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".x360.yaml")) {
        steps.push({ name: entry.name.replace(/\.x360\.yaml$/, ""), request: path.relative(destDir, full).replaceAll("\\", "/") });
      }
    }
  };
  walk(destDir);
  if (!steps.length) return;
  fs.writeFileSync(
    path.join(destDir, "x360.workflow.yaml"),
    `kind: workflow\nname: ${JSON.stringify(name)}\nsteps:\n${steps.map((step) => `  - name: ${JSON.stringify(step.name)}\n    request: ${JSON.stringify(step.request)}`).join("\n")}\n`,
  );
}

export function importPostmanEnvironment(filePath: string, destDir: string): void {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as PostmanEnvironment;
  const variables: Record<string, string> = {};
  const secrets: string[] = [];
  for (const v of raw.values || []) {
    if (!v.key || v.enabled === false) continue;
    if (v.type === "secret") secrets.push(v.key);
    else variables[v.key] = v.value || "";
  }
  saveEnvironment(destDir, {
    kind: "environment",
    name: raw.name || path.basename(filePath, ".json"),
    variables,
    secrets,
  });
}

function writeItems(items: PostmanItem[], dir: string, seqStart: number): number {
  let seq = seqStart;
  const used = new Set<string>();
  for (const item of items) {
    if (item.item) {
      const folder = path.join(dir, sanitize(item.name || "folder"));
      fs.mkdirSync(folder, { recursive: true });
      seq = writeItems(item.item, folder, seq);
      continue;
    }
    if (!item.request) continue;
    const req = typeof item.request === "string" ? { method: "GET", url: item.request } : item.request;
    const unique = uniqueName(used, item.name || "request");
    const file = path.join(dir, `${String(seq).padStart(2, "0")}-${sanitize(unique)}.x360.yaml`);
    saveRequest(file, toRequestFile(unique, seq, req, item.event));
    seq += 1;
  }
  return seq;
}

function toRequestFile(
  name: string,
  seq: number,
  req: PostmanRequest,
  events?: PostmanItem["event"],
): RequestFile {
  const urlRaw = typeof req.url === "string" ? req.url : req.url?.raw || postmanUrl(req.url);
  const params: KeyValue[] =
    typeof req.url === "object"
      ? (req.url.query || []).map((q) => ({
          name: q.key,
          value: q.value || "",
          enabled: !q.disabled,
        }))
      : [];
  const headers: KeyValue[] = parseHeaders(req.header);

  const request: RequestFile = {
    kind: "request",
    name,
    seq,
    request: {
      method: ((req.method || "GET").toUpperCase() as HttpMethod),
      url: urlRaw,
      params,
      headers,
      auth: convertAuth(req.auth) || { type: "inherit" },
      body: convertBody(req.body),
    },
  };

  const pre = scriptFromEvents(events, "prerequest");
  const post = scriptFromEvents(events, "test");
  if (pre || post) request.scripts = { pre, post };
  return request;
}

function postmanUrl(url?: { protocol?: string; host?: string | string[]; port?: string; path?: string | string[] }): string {
  if (!url?.host) return "";
  const host = Array.isArray(url.host) ? url.host.join(".") : url.host;
  const path = Array.isArray(url.path) ? url.path.join("/") : url.path || "";
  const port = url.port ? `:${url.port}` : "";
  return `${url.protocol || "https"}://${host}${port}/${path}`.replace(/\/$/, path ? "" : "/");
}

function uniqueName(used: Set<string>, name: string): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  let n = 2;
  while (used.has(`${name} ${n}`)) n += 1;
  const unique = `${name} ${n}`;
  used.add(unique);
  return unique;
}

function parseHeaders(header: PostmanRequest["header"]): KeyValue[] {
  if (!header) return [];
  if (typeof header === "string") {
    return header.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const idx = line.indexOf(":");
      if (idx < 0) return { name: line, value: "", enabled: true };
      return { name: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim(), enabled: true };
    });
  }
  return header.map((h) => ({
    name: h.key,
    value: h.value || "",
    enabled: !h.disabled,
  }));
}

function convertBody(body: PostmanRequest["body"]): RequestFile["request"]["body"] {
  if (!body || !body.mode) return { type: "none" };
  if (body.mode === "raw") {
    const raw = body.raw || "";
    const looksJson = raw.trim().startsWith("{") || raw.trim().startsWith("[");
    return looksJson ? { type: "json", json: raw } : { type: "raw", raw };
  }
  if (body.mode === "urlencoded") {
    return {
      type: "form",
      form: (body.urlencoded || []).map((f) => ({
        name: f.key,
        value: f.value || "",
        enabled: !f.disabled,
      })),
    };
  }
  if (body.mode === "formdata") {
    return {
      type: "multipart",
      multipart: (body.formdata || []).map((f) => ({
        name: f.key,
        value: f.value,
        type: f.type === "file" ? "file" : "text",
        src: Array.isArray(f.src) ? f.src[0] : f.src,
        enabled: !f.disabled,
      })),
    };
  }
  if (body.mode === "graphql") {
    return {
      type: "graphql",
      graphql: { query: body.graphql?.query || "", variables: body.graphql?.variables },
    };
  }
  return { type: "none" };
}

function convertAuth(auth?: PostmanAuth): AuthConfig | undefined {
  if (!auth || !auth.type || auth.type === "noauth") return { type: "none" };
  const kv = (arr?: Array<{ key: string; value?: string }> | Record<string, string>) => {
    const out: Record<string, string> = {};
    if (!arr) return out;
    if (Array.isArray(arr)) {
      for (const i of arr) out[i.key] = i.value || "";
      return out;
    }
    for (const [key, value] of Object.entries(arr)) out[key] = value || "";
    return out;
  };
  if (auth.type === "bearer") return { type: "bearer", token: kv(auth.bearer).token };
  if (auth.type === "basic") {
    const b = kv(auth.basic);
    return { type: "basic", username: b.username, password: b.password };
  }
  if (auth.type === "apikey") {
    const a = kv(auth.apikey);
    return {
      type: "apikey",
      key: a.key,
      value: a.value,
      in: a.in === "query" ? "query" : a.in === "cookie" ? "cookie" : "header",
    };
  }
  if (auth.type === "digest") {
    const d = kv(auth.digest);
    return { type: "digest", username: d.username, password: d.password };
  }
  if (auth.type === "oauth1") {
    const o = kv(auth.oauth1);
    return { type: "oauth1", oauth1: { consumerKey: o.consumerKey || "", consumerSecret: o.consumerSecret || "", token: o.token, tokenSecret: o.tokenSecret, signatureMethod: (o.signatureMethod as "HMAC-SHA1") || "HMAC-SHA1" } };
  }
  if (auth.type === "oauth2") {
    const o = kv(auth.oauth2);
    const grant = o.grant_type || o.grantType;
    return { type: "oauth2", oauth2: { grantType: grant === "authorization_code" || grant === "password" || grant === "client_credentials" ? grant : "client_credentials", accessTokenUrl: o.accessTokenUrl || "", clientId: o.clientId || "", clientSecret: o.clientSecret || "", scope: o.scope, username: o.username, password: o.password } };
  }
  if (auth.type === "awsv4") {
    const a = kv(auth.awsv4);
    return { type: "aws", aws: { accessKeyId: a.accessKey || "", secretAccessKey: a.secretKey || "", sessionToken: a.sessionToken, region: a.region || "us-east-1", service: a.service || "execute-api" } };
  }
  if (auth.type === "ntlm") {
    const n = kv(auth.ntlm);
    return { type: "ntlm", ntlm: { username: n.username || "", password: n.password || "", domain: n.domain } };
  }
  if (auth.type === "hawk") {
    const h = kv(auth.hawk);
    return { type: "hawk", hawk: { id: h.authId || "", key: h.authKey || "" } };
  }
  if (auth.type === "jwt" || auth.type === "jwtbearer") {
    const j = kv((auth as { jwt?: Array<{ key: string; value?: string }> }).jwt);
    return { type: "jwt", jwt: { algorithm: j.algorithm || "HS256", secret: j.secret, claims: {} } };
  }
  return { type: "none" };
}

function scriptFromEvents(events: PostmanItem["event"], listen: string): string | undefined {
  const ev = (events || []).find((e) => e.listen === listen);
  if (!ev?.script?.exec) return undefined;
  return Array.isArray(ev.script.exec) ? ev.script.exec.join("\n") : ev.script.exec;
}

function sanitize(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").replace(/\s+/g, "-").slice(0, 80) || "item";
}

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
  url?: string | { raw?: string; query?: Array<{ key: string; value?: string; disabled?: boolean }> };
  header?: Array<{ key: string; value?: string; disabled?: boolean }>;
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
  bearer?: Array<{ key: string; value?: string }>;
  basic?: Array<{ key: string; value?: string }>;
  apikey?: Array<{ key: string; value?: string }>;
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
  for (const item of items) {
    if (item.item) {
      const folder = path.join(dir, sanitize(item.name || "folder"));
      fs.mkdirSync(folder, { recursive: true });
      seq = writeItems(item.item, folder, seq);
      continue;
    }
    if (!item.request) continue;
    const req = typeof item.request === "string" ? { method: "GET", url: item.request } : item.request;
    const file = path.join(dir, `${String(seq).padStart(2, "0")}-${sanitize(item.name || "request")}.x360.yaml`);
    saveRequest(file, toRequestFile(item.name || "request", seq, req, item.event));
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
  const urlRaw = typeof req.url === "string" ? req.url : req.url?.raw || "";
  const params: KeyValue[] =
    typeof req.url === "object"
      ? (req.url.query || []).map((q) => ({
          name: q.key,
          value: q.value || "",
          enabled: !q.disabled,
        }))
      : [];
  const headers: KeyValue[] = (req.header || []).map((h) => ({
    name: h.key,
    value: h.value || "",
    enabled: !h.disabled,
  }));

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
  const kv = (arr?: Array<{ key: string; value?: string }>) => {
    const out: Record<string, string> = {};
    for (const i of arr || []) out[i.key] = i.value || "";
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
      in: a.in === "query" ? "query" : "header",
    };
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

import fs from "node:fs";
import path from "node:path";
import type { AuthConfig, BodyType, HttpMethod, KeyValue, RequestFile } from "../types.js";
import { saveCollection, saveEnvironment, saveRequest, COLLECTION_FILE } from "../format/yaml.js";

interface BruBlock {
  name: string;
  body: string;
}

export function importBruno(sourceDir: string, destDir: string): void {
  const abs = path.resolve(sourceDir);
  if (!fs.existsSync(abs)) throw new Error(`Bruno collection not found: ${abs}`);
  fs.mkdirSync(destDir, { recursive: true });

  const brunoJson = path.join(abs, "bruno.json");
  let collectionName = path.basename(abs);
  if (fs.existsSync(brunoJson)) {
    const meta = JSON.parse(fs.readFileSync(brunoJson, "utf8")) as { name?: string };
    if (meta.name) collectionName = meta.name;
  }

  const collectionBru = path.join(abs, "collection.bru");
  const collectionBlocks = fs.existsSync(collectionBru) ? parseBru(fs.readFileSync(collectionBru, "utf8")) : [];
  const collectionHeaders = pairsFromBlock(collectionBlocks.find((block) => block.name === "headers")?.body || "");
  saveCollection(destDir, {
    kind: "collection",
    name: collectionName,
    version: 1,
    headers: collectionHeaders,
  });

  walkBruno(abs, destDir, abs);

  const envDir = path.join(abs, "environments");
  if (fs.existsSync(envDir)) {
    for (const file of fs.readdirSync(envDir)) {
      if (!file.endsWith(".bru")) continue;
      const parsed = parseBru(fs.readFileSync(path.join(envDir, file), "utf8"));
      const varsBlock = parsed.find((b) => b.name === "vars");
      const variables: Record<string, string> = {};
      const secrets: string[] = [];
      if (varsBlock) {
        for (const line of varsBlock.body.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("~")) continue;
          const secret = trimmed.startsWith("secret:");
          const raw = secret ? trimmed.slice("secret:".length).trim() : trimmed;
          const idx = raw.indexOf(":");
          if (idx < 0) continue;
          const key = raw.slice(0, idx).trim();
          const value = raw.slice(idx + 1).trim();
          if (secret) secrets.push(key);
          else variables[key] = value;
        }
      }
      saveEnvironment(destDir, {
        kind: "environment",
        name: file.replace(/\.bru$/, ""),
        variables,
        secrets,
      });
    }
  }
}

function walkBruno(srcRoot: string, destRoot: string, dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "environments") continue;
      const rel = path.relative(srcRoot, full);
      fs.mkdirSync(path.join(destRoot, rel), { recursive: true });
      walkBruno(srcRoot, destRoot, full);
    } else if (entry.isFile() && entry.name.endsWith(".bru") && entry.name !== "folder.bru" && entry.name !== "collection.bru") {
      const relDir = path.relative(srcRoot, dir);
      const destFile = path.join(
        destRoot,
        relDir,
        entry.name.replace(/\.bru$/, ".x360.yaml"),
      );
      const request = bruToRequest(fs.readFileSync(full, "utf8"), entry.name.replace(/\.bru$/, ""));
      saveRequest(destFile, request);
    }
  }
}

export function parseBru(text: string): BruBlock[] {
  const blocks: BruBlock[] = [];
  const re = /^([A-Za-z0-9:_-]+)\s*\{([\s\S]*?)^\}/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    blocks.push({ name: match[1], body: match[2].replace(/^\n/, "").replace(/\n$/, "") });
  }
  return blocks;
}

function dictFromBlock(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(":");
    if (idx < 0) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

function pairsFromBlock(body: string): KeyValue[] {
  const items: KeyValue[] = [];
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const enabled = !trimmed.startsWith("~");
    const raw = enabled ? trimmed : trimmed.slice(1).trim();
    const idx = raw.indexOf(":");
    if (idx < 0) continue;
    items.push({
      name: raw.slice(0, idx).trim(),
      value: raw.slice(idx + 1).trim(),
      enabled,
    });
  }
  return items;
}

export function bruToRequest(text: string, fallbackName: string): RequestFile {
  const blocks = parseBru(text);
  const meta = dictFromBlock(blocks.find((b) => b.name === "meta")?.body || "");
  const methodBlock = blocks.find((b) =>
    ["get", "post", "put", "patch", "delete", "head", "options"].includes(b.name),
  );
  const method = ((methodBlock?.name || "get").toUpperCase() as HttpMethod);
  const methodDict = dictFromBlock(methodBlock?.body || "");
  const headers = pairsFromBlock(blocks.find((b) => b.name === "headers")?.body || "");
  const params = pairsFromBlock(
    blocks.find((b) => b.name === "params:query" || b.name === "query")?.body || "",
  );

  let auth: AuthConfig = { type: (methodDict.auth as AuthConfig["type"]) || "none" };
  if (blocks.find((b) => b.name === "auth:bearer")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:bearer")!.body);
    auth = { type: "bearer", token: d.token };
  } else if (blocks.find((b) => b.name === "auth:basic")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:basic")!.body);
    auth = { type: "basic", username: d.username, password: d.password };
  } else if (blocks.find((b) => b.name === "auth:digest")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:digest")!.body);
    auth = { type: "digest", username: d.username, password: d.password };
  } else if (blocks.find((b) => b.name === "auth:apikey")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:apikey")!.body);
    auth = { type: "apikey", key: d.key, value: d.value, in: d.placement === "queryparams" ? "query" : "header" };
  } else if (blocks.find((b) => b.name === "auth:oauth2")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:oauth2")!.body);
    auth = { type: "oauth2", oauth2: { grantType: "client_credentials", accessTokenUrl: d.access_token_url || d.accessTokenUrl || "", clientId: d.client_id || d.clientId || "", clientSecret: d.client_secret || d.clientSecret || "", scope: d.scope } };
  } else if (blocks.find((b) => b.name === "auth:awsv4")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:awsv4")!.body);
    auth = { type: "aws", aws: { accessKeyId: d.accessKeyId || "", secretAccessKey: d.secretAccessKey || "", region: d.region || "us-east-1", service: d.service || "execute-api", sessionToken: d.sessionToken } };
  } else if (blocks.find((b) => b.name === "auth:ntlm")) {
    const d = dictFromBlock(blocks.find((b) => b.name === "auth:ntlm")!.body);
    auth = { type: "ntlm", ntlm: { username: d.username || "", password: d.password || "", domain: d.domain } };
  }

  const bodyType = (methodDict.body || "none") as BodyType | "none";
  const request: RequestFile = {
    kind: "request",
    name: meta.name || fallbackName,
    seq: meta.seq ? Number(meta.seq) : undefined,
    request: {
      method,
      url: methodDict.url || "",
      headers,
      params,
      auth,
      body: { type: bodyType === "none" ? "none" : (bodyType as BodyType) },
    },
  };

  const jsonBody = blocks.find((b) => b.name === "body:json" || b.name === "body");
  if (jsonBody && (bodyType === "json" || methodDict.body === "json")) {
    request.request.body = { type: "json", json: jsonBody.body.trim() };
  }
  const rawBody = blocks.find((b) => b.name === "body:text" || b.name === "body:raw");
  if (rawBody) request.request.body = { type: "raw", raw: rawBody.body };

  const pre = blocks.find((b) => b.name === "script:pre-request");
  const post = blocks.find((b) => b.name === "script:post-response" || b.name === "tests");
  if (pre || post) {
    request.scripts = { pre: pre?.body, post: post?.body };
  }
  return request;
}

export { COLLECTION_FILE };

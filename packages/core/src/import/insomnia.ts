import fs from "node:fs";
import path from "node:path";
import type { AuthConfig, HttpMethod, RequestFile } from "../types.js";
import { saveCollection, saveEnvironment, saveRequest } from "../format/yaml.js";

interface InsomniaExport {
  type?: string;
  __export_format?: number;
  resources?: InsomniaResource[];
  collection?: InsomniaResource[];
}

interface InsomniaResource {
  _id?: string;
  _type?: string;
  parentId?: string;
  name?: string;
  method?: string;
  url?: string;
  headers?: Array<{ name?: string; value?: string; disabled?: boolean }>;
  parameters?: Array<{ name?: string; value?: string; disabled?: boolean }>;
  body?: { mimeType?: string; text?: string };
  authentication?: Record<string, string>;
  data?: Record<string, string>;
}

export function importInsomnia(filePath: string, destDir: string): void {
  const doc = JSON.parse(fs.readFileSync(filePath, "utf8")) as InsomniaExport;
  const resources = doc.resources || doc.collection || [];
  if (!resources.length && doc.__export_format !== 4 && doc.__export_format !== 5 && doc.type !== "export") {
    throw new Error("File is not an Insomnia v4 or v5 export. Fix: export the collection as JSON from Insomnia.");
  }
  fs.mkdirSync(destDir, { recursive: true });
  const workspace = resources.find((item) => item._type === "workspace") || resources.find((item) => item._type === "collection");
  saveCollection(destDir, {
    kind: "collection",
    name: workspace?.name || path.basename(filePath),
    version: 1,
  });
  for (const env of resources.filter((item) => item._type === "environment")) {
    const variables: Record<string, string> = {};
    for (const [key, value] of Object.entries(env.data || {})) {
      if (typeof value === "string") variables[key] = value;
    }
    saveEnvironment(destDir, { kind: "environment", name: env.name || "environment", variables });
  }
  let seq = 1;
  for (const item of resources.filter((resource) => resource._type === "request")) {
    const request: RequestFile = {
      kind: "request",
      name: item.name || `Request ${seq}`,
      seq,
      request: {
        method: ((item.method || "GET").toUpperCase() as HttpMethod),
        url: item.url || "",
        headers: (item.headers || []).map((header) => ({ name: header.name || "", value: header.value || "", enabled: !header.disabled })),
        params: (item.parameters || []).map((param) => ({ name: param.name || "", value: param.value || "", enabled: !param.disabled })),
        auth: insomniaAuth(item.authentication),
        body: item.body?.text
          ? { type: item.body.mimeType?.includes("json") ? "json" : "raw", json: item.body.mimeType?.includes("json") ? item.body.text : undefined, raw: item.body.text }
          : { type: "none" },
      },
    };
    saveRequest(path.join(destDir, `${String(seq).padStart(3, "0")}-${sanitize(request.name)}.x360.yaml`), request);
    seq += 1;
  }
}

function insomniaAuth(auth?: Record<string, string>): AuthConfig {
  if (!auth || !auth.type || auth.type === "none") return { type: "none" };
  if (auth.type === "bearer") return { type: "bearer", token: auth.token || "" };
  if (auth.type === "basic") return { type: "basic", username: auth.username, password: auth.password };
  if (auth.type === "digest") return { type: "digest", username: auth.username, password: auth.password };
  if (auth.type === "apikey" || auth.type === "apiKey") {
    return { type: "apikey", key: auth.key, value: auth.value, in: auth.addTo === "queryParams" ? "query" : "header" };
  }
  if (auth.type === "oauth2") {
    return {
      type: "oauth2",
      oauth2: {
        grantType: auth.grantType === "authorization_code" ? "authorization_code" : "client_credentials",
        accessTokenUrl: auth.accessTokenUrl || "",
        clientId: auth.clientId || "",
        clientSecret: auth.clientSecret || "",
        scope: auth.scope,
      },
    };
  }
  if (auth.type === "oauth1") {
    return { type: "oauth1", oauth1: { consumerKey: auth.consumerKey || "", consumerSecret: auth.consumerSecret || "", token: auth.tokenKey, tokenSecret: auth.tokenSecret } };
  }
  if (auth.type === "ntlm") return { type: "ntlm", ntlm: { username: auth.username || "", password: auth.password || "", domain: auth.domain } };
  if (auth.type === "hawk") return { type: "hawk", hawk: { id: auth.id || auth.hawkId || "", key: auth.key || auth.hawkKey || "" } };
  return { type: "none" };
}

function sanitize(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").replace(/\s+/g, "-").slice(0, 80) || "item";
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RunOptions, RunSummary } from "../types.js";
import { saveCollection, saveEnvironment, saveRequest } from "../format/yaml.js";
import { runCollection } from "../runner/run.js";
import { getByJsonPath } from "../vars/jsonpath.js";
import { dynamicHttpValue, httpFileToRequests, parseHttpFile } from "./parse.js";

export async function runHttpFile(filePath: string, options: Omit<RunOptions, "collectionDir"> = {}): Promise<RunSummary> {
  const text = fs.readFileSync(filePath, "utf8");
  const parsed = parseHttpFile(text);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-http-"));
  try {
    const publicEnv = loadHttpEnvironmentFile(path.dirname(filePath), "http-client.env.json", options.envName);
    const privateEnv = loadHttpEnvironmentFile(path.dirname(filePath), "http-client.private.env.json", options.envName);
    const variables = { ...parsed.variables, ...publicEnv };
    for (const [key, value] of Object.entries(variables)) {
      variables[key] = expandDynamic(value, options);
    }
    const secretValues = { ...(options.secretValues || {}) };
    for (const [key, value] of Object.entries(privateEnv)) {
      secretValues[key] = expandDynamic(value, options);
      delete variables[key];
    }
    saveCollection(dir, { kind: "collection", name: path.basename(filePath), version: 1, variables });
    saveEnvironment(dir, {
      kind: "environment",
      name: options.envName || "http",
      variables,
      secrets: Object.keys(privateEnv),
    });
    const requests = httpFileToRequests(parsed);
    requests.forEach((request, index) => {
      saveRequest(path.join(dir, `${String(index + 1).padStart(2, "0")}.x360.yaml`), request);
    });
    const summary = await runCollection({
      ...options,
      collectionDir: dir,
      envName: options.envName || "http",
      secretValues,
      parallel: 1,
    });
    applyResponseChains(summary);
    return summary;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function loadHttpEnvironmentFile(dir: string, file: string, envName?: string): Record<string, string> {
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) return {};
  const doc = JSON.parse(fs.readFileSync(full, "utf8")) as Record<string, Record<string, string>>;
  const selected = (envName && doc[envName]) || doc.development || doc.local || Object.values(doc)[0] || {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(selected)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

function expandDynamic(value: string, options: Omit<RunOptions, "collectionDir">): string {
  let out = "";
  let cursor = 0;
  while (cursor < value.length) {
    const start = value.indexOf("{{", cursor);
    if (start < 0) return out + value.slice(cursor);
    const end = value.indexOf("}}", start + 2);
    if (end < 0) return out + value.slice(cursor);
    out += value.slice(cursor, start);
    const raw = value.slice(start, end + 2);
    const dynamic = dynamicHttpValue(value.slice(start + 2, end).trim(), {}, process.env);
    out += dynamic ?? raw;
    cursor = end + 2;
  }
  return out;
}

function applyResponseChains(summary: RunSummary): void {
  const bodies = new Map(summary.results.map((result) => [result.name, result.response?.bodyJson ?? result.response?.bodyText]));
  for (const result of summary.results) {
    const token = findResponseChain(result.url);
    if (!token) continue;
    const body = bodies.get(token.name);
    const value = body && typeof body === "object" ? getByJsonPath(body, token.path) : undefined;
    if (value !== undefined) result.url = result.url.replace(token.raw, String(value));
  }
}

function findResponseChain(url: string): { raw: string; name: string; path: string } | undefined {
  const start = url.indexOf("{{");
  if (start < 0) return undefined;
  const end = url.indexOf("}}", start + 2);
  if (end < 0) return undefined;
  const inner = url.slice(start + 2, end).trim();
  const marker = ".response.body.";
  const at = inner.indexOf(marker);
  if (at <= 0) return undefined;
  return { raw: url.slice(start, end + 2), name: inner.slice(0, at), path: inner.slice(at + marker.length) };
}

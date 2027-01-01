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
  const env = loadHttpEnvironments(path.dirname(filePath), options.envName);
  const variables = { ...parsed.variables, ...env };
  for (const [key, value] of Object.entries(variables)) {
    variables[key] = expandDynamic(value, options);
  }
  saveCollection(dir, { kind: "collection", name: path.basename(filePath), version: 1, variables });
  saveEnvironment(dir, { kind: "environment", name: options.envName || "http", variables });
  const requests = httpFileToRequests(parsed);
  requests.forEach((request, index) => {
    saveRequest(path.join(dir, `${String(index + 1).padStart(2, "0")}.x360.yaml`), request);
  });
  const summary = await runCollection({
    ...options,
    collectionDir: dir,
    envName: options.envName || "http",
    parallel: 1,
  });
  applyResponseChains(summary);
  return summary;
}

function loadHttpEnvironments(dir: string, envName?: string): Record<string, string> {
  const files = ["http-client.env.json", "http-client.private.env.json"];
  const merged: Record<string, string> = {};
  for (const file of files) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) continue;
    const doc = JSON.parse(fs.readFileSync(full, "utf8")) as Record<string, Record<string, string>>;
    const selected = (envName && doc[envName]) || doc.development || doc.local || Object.values(doc)[0] || {};
    Object.assign(merged, selected);
  }
  return merged;
}

function expandDynamic(value: string, options: Omit<RunOptions, "collectionDir">): string {
  return value.replace(/\{\{\s*([^}]+)\s*\}\}/g, (all, raw: string) => {
    const dynamic = dynamicHttpValue(raw.trim(), {}, process.env);
    return dynamic ?? all;
  });
}

function applyResponseChains(summary: RunSummary): void {
  const bodies = new Map(summary.results.map((result) => [result.name, result.response?.bodyJson ?? result.response?.bodyText]));
  for (const result of summary.results) {
    const token = result.url.match(/\{\{\s*([A-Za-z0-9_]+)\.response\.body\.(\$[^}]*)\}\}/);
    if (!token) continue;
    const body = bodies.get(token[1]);
    const value = body && typeof body === "object" ? getByJsonPath(body, token[2]) : undefined;
    if (value !== undefined) result.url = result.url.replace(token[0], String(value));
  }
}

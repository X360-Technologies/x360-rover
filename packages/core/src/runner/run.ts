import path from "node:path";
import type {
  AssertionResult,
  AuthConfig,
  EnvironmentFile,
  ExtractRule,
  KeyValue,
  LoadedCollection,
  LoadedFolder,
  LoadedRequest,
  RequestRunResult,
  RunOptions,
  RunSummary,
  SecretStore,
} from "../types.js";
import { loadCollection } from "../format/yaml.js";
import { defaultDotenvPaths, loadDotenvFiles } from "../vars/dotenv.js";
import {
  collectSecretValues,
  interpolate,
  maskSecrets,
  type ResolveContext,
} from "../vars/resolve.js";
import { getByJsonPath, stringifyExtracted } from "../vars/jsonpath.js";
import { prepareRequest, sendPrepared } from "../http/execute.js";
import { assertJsonSchema } from "../assert/schema.js";
import { loadIterationData } from "../data/iterations.js";
import fs from "node:fs";
import {
  createRequestFacade,
  createResponseFacade,
  runScript,
  type ScriptRuntime,
} from "../script/sandbox.js";
import { expect } from "../assert/expect.js";

export async function runCollection(options: RunOptions): Promise<RunSummary> {
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const collection = loadCollection(options.collectionDir);
  const cwd = options.cwd || process.cwd();
  const dotenv = loadDotenvFiles([
    ...(options.dotenvPath ? [options.dotenvPath] : []),
    ...defaultDotenvPaths(collection.rootDir, cwd),
  ]);

  const envFile = pickEnvironment(collection, options.envName);
  const secrets = buildSecretStore(envFile, dotenv, process.env);
  const vars: Record<string, string> = {
    ...(collection.collection.variables || {}),
    ...(envFile?.variables || {}),
    ...(options.envVars || {}),
  };

  const ctx: ResolveContext = { vars, secrets, processEnv: process.env, strictVars: options.strictVars };
  const secretValues = () => collectSecretValues({ ...ctx, vars });
  const iterations = options.iterationDataPath
    ? loadIterationData(options.iterationDataPath)
    : [undefined];

  let selected = collection.requests.filter((r) => r.data.enabled !== false);
  if (options.folderFilter) {
    const folder = options.folderFilter.replaceAll("\\", "/").replace(/\/$/, "");
    selected = selected.filter(
      (r) => r.folderPath === folder || r.folderPath.startsWith(`${folder}/`) || r.relativePath.startsWith(`${folder}/`),
    );
  }
  if (options.requestFilter) {
    const needle = options.requestFilter.replaceAll("\\", "/");
    selected = selected.filter(
      (r) =>
        r.relativePath === needle ||
        r.relativePath.endsWith(needle) ||
        r.data.name === needle ||
        path.basename(r.relativePath) === needle,
    );
  }
  if (options.tags?.length) {
    selected = selected.filter((r) => options.tags!.every((t) => (r.data.tags || []).includes(t)));
  }

  const results: RequestRunResult[] = [];
  const parallel = Math.max(1, options.parallel || 1);
  const sequential = parallel === 1;

  for (let i = 0; i < iterations.length; i++) {
    const row = iterations[i];
    const iterCtx: ResolveContext = row
      ? { ...ctx, vars: { ...ctx.vars, ...row, iteration: String(i + 1) } }
      : ctx;
    const label = row ? ` [iteration ${i + 1}]` : "";
    if (sequential) {
      for (const req of selected) {
        if (options.delayMs) await sleep(options.delayMs);
        const result = await runOne(req, collection, iterCtx, options, secretValues);
        if (label) result.name = `${result.name}${label}`;
        results.push(result);
        if (options.bail && !result.passed) break;
      }
    } else {
      const queue = [...selected];
      const workers = Array.from({ length: parallel }, async () => {
        while (queue.length) {
          const req = queue.shift();
          if (!req) break;
          if (options.delayMs) await sleep(options.delayMs);
          const result = await runOne(req, collection, iterCtx, options, secretValues);
          if (label) result.name = `${result.name}${label}`;
          results.push(result);
        }
      });
      await Promise.all(workers);
    }
    if (options.bail && results.some((r) => !r.passed)) break;
  }
  if (!sequential) results.sort((a, b) => a.relativePath.localeCompare(b.relativePath) || a.name.localeCompare(b.name));

  if (options.history !== false) {
    writeHistory(collection.rootDir, results, secretValues());
  }

  const finished = Date.now();
  const passed = results.filter((r) => r.passed && !r.skipped).length;
  const failed = results.filter((r) => !r.passed && !r.skipped).length;
  const skipped = results.filter((r) => r.skipped).length;

  return {
    collection: collection.collection.name,
    environment: envFile?.name || options.envName,
    startedAt,
    finishedAt: new Date(finished).toISOString(),
    durationMs: finished - started,
    total: results.length,
    passed,
    failed,
    skipped,
    results,
  };
}

async function runOne(
  loaded: LoadedRequest,
  collection: LoadedCollection,
  ctx: ResolveContext,
  options: RunOptions,
  secretValues: () => string[],
): Promise<RequestRunResult> {
  const retries = Math.max(0, options.retry || 0);
  let last: RequestRunResult | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    last = await executeRequest(loaded, collection, ctx, options, secretValues);
    if (last.passed) return last;
  }
  return last!;
}

async function executeRequest(
  loaded: LoadedRequest,
  collection: LoadedCollection,
  ctx: ResolveContext,
  options: RunOptions,
  secretValues: () => string[],
): Promise<RequestRunResult> {
  const logs: string[] = [];
  const data = structuredClone(loaded.data);
  const started = Date.now();
  const extracts: Record<string, string> = {};
  const assertions: AssertionResult[] = [];

  try {
    const inherited = inheritSettings(loaded, collection);
    const runtimeVars = ctx.vars;
    const runtime: ScriptRuntime = {
      req: createRequestFacade(data.request),
      vars: runtimeVars,
      logs,
      tests: assertions,
    };

    const preScripts = [
      collection.collection.scripts?.pre,
      inherited.folderScripts?.pre,
      data.scripts?.pre,
    ].filter(Boolean) as string[];
    for (const script of preScripts) runScript(script, runtime);

    const prepared = await prepareRequest(
      data.request,
      ctx,
      {
        headers: inherited.headers,
        auth: inherited.auth,
        baseUrl: collection.collection.baseUrl,
      },
      collection.rootDir,
      options.timeoutMs,
    );

    const response = await sendPrepared(prepared, options.http || {});
    runtime.res = createResponseFacade(response);

    const postScripts = [
      data.scripts?.post,
      inherited.folderScripts?.post,
      collection.collection.scripts?.post,
    ].filter(Boolean) as string[];
    for (const script of postScripts) runScript(script, runtime);

    for (const test of data.tests || []) {
      if (test.script) {
        runScript(test.script, runtime);
      } else if (test.expression) {
        try {
          evaluateExpression(test.expression, runtime);
          assertions.push({ name: test.name, passed: true });
        } catch (err) {
          assertions.push({
            name: test.name,
            passed: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      if (test.schema) {
        try {
          assertJsonSchema(response.bodyJson ?? tryParse(response.bodyText), test.schema);
          assertions.push({ name: `${test.name} (schema)`, passed: true });
        } catch (err) {
          assertions.push({
            name: `${test.name} (schema)`,
            passed: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      if (test.snapshot) {
        const snapPath = `${loaded.filePath}.snap`;
        const actual = response.bodyText;
        if (options.updateSnapshots || !fs.existsSync(snapPath)) {
          fs.writeFileSync(snapPath, actual, "utf8");
          assertions.push({ name: `${test.name} (snapshot)`, passed: true });
        } else {
          const expected = fs.readFileSync(snapPath, "utf8");
          if (expected === actual) assertions.push({ name: `${test.name} (snapshot)`, passed: true });
          else {
            assertions.push({
              name: `${test.name} (snapshot)`,
              passed: false,
              error: `Snapshot mismatch for ${loaded.relativePath}\n--- expected\n${expected.slice(0, 400)}\n+++ actual\n${actual.slice(0, 400)}`,
            });
          }
        }
      }
    }

    for (const rule of data.extract || []) {
      const value = extractValue(rule, response);
      extracts[rule.name] = value;
      ctx.vars[rule.name] = value;
    }

    const failedAssert = assertions.some((a) => !a.passed);
    const passed = !failedAssert;
    const maskedLogs = logs.map((l) => maskSecrets(l, secretValues()));

    return {
      name: data.name,
      relativePath: loaded.relativePath,
      method: prepared.method,
      url: maskSecrets(prepared.url, secretValues()),
      status: response.status,
      timeMs: Date.now() - started,
      passed,
      error: failedAssert ? "One or more assertions failed" : undefined,
      assertions,
      extracts,
      requestHeaders: maskHeaders(prepared.headers, secretValues()),
      response: {
        ...response,
        bodyText: maskSecrets(response.bodyText, secretValues()),
        headers: maskHeaders(response.headers, secretValues()),
      },
      logs: maskedLogs,
    };
  } catch (err) {
    return {
      name: data.name,
      relativePath: loaded.relativePath,
      method: data.request.method,
      url: maskSecrets(data.request.url, secretValues()),
      timeMs: Date.now() - started,
      passed: false,
      error: maskSecrets(
        err instanceof Error ? `${err.message}${err.stack ? `\n${err.stack}` : ""}` : String(err),
        secretValues(),
      ),
      assertions,
      extracts,
      logs: logs.map((l) => maskSecrets(l, secretValues())),
    };
  }
}

function evaluateExpression(expression: string, runtime: ScriptRuntime): void {
  const sandbox = {
    res: runtime.res,
    req: runtime.req,
    expect,
    vars: runtime.vars,
  };
  const fn = new Function(
    "res",
    "req",
    "expect",
    "vars",
    `"use strict"; return (${expression});`,
  );
  const result = fn(sandbox.res, sandbox.req, sandbox.expect, sandbox.vars);
  if (result === false) {
    throw new Error(`Expression returned false: ${expression}`);
  }
}

function extractValue(
  rule: ExtractRule,
  response: { status: number; headers: Record<string, string>; bodyJson?: unknown; bodyText: string },
): string {
  if (rule.from === "status") return String(response.status);
  if (rule.from === "header") {
    const name = (rule.header || rule.path || "").toLowerCase();
    return response.headers[name] || "";
  }
  const source = response.bodyJson !== undefined ? response.bodyJson : tryParse(response.bodyText);
  const value = rule.path ? getByJsonPath(source, rule.path) : source;
  return stringifyExtracted(value);
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function inheritSettings(loaded: LoadedRequest, collection: LoadedCollection) {
  const headers: KeyValue[] = [...(collection.collection.headers || [])];
  let auth: AuthConfig | undefined = collection.collection.auth;
  const folderScripts: { pre?: string; post?: string } = {};
  const folders = folderChain(loaded.folderPath, collection.folders);
  for (const folder of folders) {
    if (folder.data.headers) headers.push(...folder.data.headers);
    if (folder.data.auth && folder.data.auth.type !== "inherit") auth = folder.data.auth;
    if (folder.data.scripts?.pre) folderScripts.pre = folder.data.scripts.pre;
    if (folder.data.scripts?.post) folderScripts.post = folder.data.scripts.post;
  }
  return { headers, auth, folderScripts };
}

function folderChain(folderPath: string, folders: LoadedFolder[]): LoadedFolder[] {
  if (!folderPath || folderPath === ".") return [];
  const parts = folderPath.split("/").filter(Boolean);
  const chain: LoadedFolder[] = [];
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    const found = folders.find((f) => f.relativePath === acc);
    if (found) chain.push(found);
  }
  return chain;
}

function pickEnvironment(
  collection: LoadedCollection,
  envName?: string,
): EnvironmentFile | undefined {
  if (!envName) return collection.environments[0];
  const found = collection.environments.find((e) => e.name === envName);
  if (!found) {
    throw new Error(
      `Environment "${envName}" not found. Available: ${collection.environments.map((e) => e.name).join(", ") || "(none)"}`,
    );
  }
  return found;
}

function buildSecretStore(
  envFile: EnvironmentFile | undefined,
  dotenv: Record<string, string>,
  processEnv: NodeJS.ProcessEnv,
): SecretStore {
  const names = new Set<string>(envFile?.secrets || []);
  const values: Record<string, string> = { ...dotenv };
  for (const name of names) {
    if (processEnv[name] !== undefined) values[name] = processEnv[name] as string;
    else if (dotenv[name] !== undefined) values[name] = dotenv[name];
  }
  for (const [k, v] of Object.entries(dotenv)) {
    names.add(k);
    if (processEnv[k] === undefined) values[k] = v;
  }
  return { values, names };
}

function maskHeaders(
  headers: Record<string, string>,
  secrets: string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (lower === "authorization" || lower.includes("api-key") || lower.includes("token")) {
      out[k] = "***";
    } else {
      out[k] = maskSecrets(v, secrets);
    }
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeHistory(rootDir: string, results: RequestRunResult[], secrets: string[]): void {
  const dir = path.join(rootDir, ".x360");
  fs.mkdirSync(dir, { recursive: true });
  const line = JSON.stringify({
    at: new Date().toISOString(),
    results: results.map((r) => ({
      name: r.name,
      method: r.method,
      url: maskSecrets(r.url, secrets),
      status: r.status,
      passed: r.passed,
      timeMs: r.timeMs,
    })),
  });
  fs.appendFileSync(path.join(dir, "history.jsonl"), maskSecrets(line, secrets) + "\n", "utf8");
}

export { interpolate };

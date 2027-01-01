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
  RequestConfig,
  RequestRunResult,
  RunOptions,
  RunSummary,
  SecretStore,
} from "../types.js";
import { loadCollection, readYamlFile } from "../format/yaml.js";
import type { RequestFile } from "../types.js";
import { enabledValues, entriesFrom, loadGlobals } from "../environments.js";
import type { VariableScope } from "../vars/resolve.js";
import { resolveVariable } from "../vars/resolve.js";
import { defaultDotenvPaths, loadDotenvFiles } from "../vars/dotenv.js";
import {
  collectSecretValues,
  interpolate,
  maskResultSecrets,
  maskSecrets,
  type ResolveContext,
} from "../vars/resolve.js";
import { getByJsonPath, stringifyExtracted } from "../vars/jsonpath.js";
import { prepareRequest, sendPrepared } from "../http/execute.js";
import { assertJsonSchema } from "../assert/schema.js";
import { loadIterationData } from "../data/iterations.js";
import { confineFile } from "../security/paths.js";
import fs from "node:fs";
import {
  createRequestFacade,
  createResponseFacade,
  evaluateExpression,
  runScript,
  type ScriptRuntime,
} from "../script/sandbox.js";
import { explainError, formatHelp } from "../errors.js";
import { runProtocol } from "../protocol/session.js";
import { redactHeaders, redactText, redactUnknown } from "../security/redact.js";
import { appendFileAtomic, writeFileAtomic } from "../security/atomic.js";
import type { VariableSource } from "../types.js";

export async function runCollection(options: RunOptions): Promise<RunSummary> {
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const collection = loadCollection(options.collectionDir);
  const cwd = options.cwd || process.cwd();
  const dotenv = loadDotenvFiles([
    ...(options.dotenvPath ? [options.dotenvPath] : []),
    ...defaultDotenvPaths(collection.rootDir, cwd),
  ]);

  const envFile = pickEnvironment(collection, options.noEnvironment ? "" : options.envName, options.noEnvironment);
  const secrets = buildSecretStore(envFile, dotenv, process.env, options.secretValues);
  const globals = loadGlobals(collection.rootDir);
  const runtime: Record<string, string> = { ...(options.envVars || {}) };
  const vars = runtime;
  const envEntries = envFile ? entriesFrom(envFile) : [];
  const envEnabled = enabledValues(envEntries);
  const globalEnabled = enabledValues(entriesFrom(globals));
  const baseScopes: VariableScope[] = [
    { scope: "runtime", values: runtime },
    { scope: "environment", values: envEnabled.values, secrets: envEnabled.secrets },
    { scope: "collection", values: { ...(collection.collection.variables || {}) } },
    { scope: "global", values: globalEnabled.values, secrets: globalEnabled.secrets },
  ];

  const ctx: ResolveContext = { vars, secrets, processEnv: process.env, strictVars: options.strictVars, scopes: baseScopes };
  const secretValues = () => collectSecretValues({ ...ctx, vars });
  const iterations = options.iterationDataPath
    ? loadIterationData(confineIterationData(collection.rootDir, cwd, options.iterationDataPath))
    : [undefined];

  let selected = collection.requests.filter((r) => r.data.enabled !== false);
  if (options.folderFilter) {
    const folder = options.folderFilter.replaceAll("\\", "/").replace(/\/$/, "");
    selected = selected.filter(
      (r) => r.folderPath === folder || r.folderPath.startsWith(`${folder}/`) || r.relativePath.startsWith(`${folder}/`),
    );
  }
  if (options.requestPath) {
    const filePath = path.resolve(options.requestPath);
    const data = readYamlFile<RequestFile>(filePath);
    selected = [{
      filePath,
      relativePath: path.relative(collection.rootDir, filePath).replaceAll("\\", "/") || path.basename(filePath),
      folderPath: "",
      data,
    }];
  } else if (options.requestFilter) {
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
      ? {
          ...ctx,
          vars: { ...ctx.vars, ...row, iteration: String(i + 1) },
          scopes: [{ scope: "runtime", values: { ...ctx.vars, ...row, iteration: String(i + 1) } }, ...(ctx.scopes || []).filter((scope) => scope.scope !== "runtime")],
        }
      : ctx;
    const label = row ? ` [iteration ${i + 1}]` : "";
    if (sequential) {
      const byName = new Map(selected.map((req) => [req.data.name, req]));
      let cursor = 0;
      let jumps = 0;
      while (cursor < selected.length) {
        const req = selected[cursor];
        if (options.signal?.aborted) break;
        if (options.delayMs) await sleep(options.delayMs);
        const result = await runOne(req, collection, iterCtx, options, secretValues);
        const next = iterCtx.vars.$nextRequest;
        if (next) {
          delete iterCtx.vars.$nextRequest;
          result.nextRequest = next;
        }
        if (label) result.name = `${result.name}${label}`;
        iterCtx.responses = iterCtx.responses || {};
        iterCtx.responses[req.data.name] = {
          status: result.status,
          body: result.response?.bodyJson ?? result.response?.bodyText,
          headers: result.response?.headers,
        };
        results.push(result);
        if (options.bail && !result.passed) break;
        if (next && !options.requestPath) {
          jumps += 1;
          if (jumps > 100) throw new Error("setNextRequest exceeded 100 jumps");
          const target = byName.get(next) || selected.find((item) => item.relativePath === next || item.relativePath.endsWith(next));
          if (!target) throw new Error(`setNextRequest target "${next}" was not found`);
          cursor = selected.indexOf(target);
          continue;
        }
        cursor += 1;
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
    writeHistory(collection.rootDir, results, secretValues(), options.historyLimit ?? 200);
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
  ctx = requestContext(ctx, loaded, collection);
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
      sendRequest: options.scriptsEnabled === false || !scriptUsesSendRequest(loaded, collection)
        ? undefined
        : async (spec) => {
            const prepared = await prepareRequest(
              { method: (spec.method || "GET") as RequestConfig["method"], url: spec.url, headers: Object.entries(spec.headers || {}).map(([name, value]) => ({ name, value })), body: spec.body ? { type: "raw", raw: spec.body } : { type: "none" } },
              ctx,
              {},
              collection.rootDir,
              options.timeoutMs,
            );
            const sent = await sendPrepared(prepared, {
              ...(options.http || {}),
              ssrfGuard: options.http?.ssrfGuard ?? true,
              signal: options.signal || options.http?.signal,
            });
            return {
              status: sent.status,
              headers: redactHeaders(sent.headers, secretValues()),
              body: redactText(sent.bodyText || "", secretValues()),
            };
          },
    };

    const preScripts = [
      collection.collection.scripts?.pre,
      inherited.folderScripts?.pre,
      data.scripts?.pre,
    ].filter(Boolean) as string[];
    if (options.scriptsEnabled === false && preScripts.length) {
      logs.push("Scripts are disabled in Restricted Mode.");
    } else {
      for (const script of preScripts) await runScript(script, runtime);
    }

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

    const protocol = data.request.protocol || "http";
    const response =
      protocol === "http"
        ? await sendPrepared(prepared, {
            ...(options.http || {}),
            tls: mergeTls(options.http?.tls, data.request.tls),
            signal: options.signal || options.http?.signal,
          })
        : await runProtocol(
            data.request,
            prepared.url,
            prepared.headers,
            collection.rootDir,
            options.signal || options.http?.signal,
            options.timeoutMs || data.request.timeoutMs,
            mergeTls(options.http?.tls, data.request.tls),
          );
    runtime.res = createResponseFacade(response);

    const postScripts = [
      data.scripts?.post,
      inherited.folderScripts?.post,
      collection.collection.scripts?.post,
    ].filter(Boolean) as string[];
    if (options.scriptsEnabled !== false) {
      for (const script of postScripts) await runScript(script, runtime);
    }

    if (options.contractPath && response) {
      const { readYamlFile } = await import("../format/yaml.js");
      const spec = options.contractPath.endsWith(".json")
        ? JSON.parse((await import("node:fs")).readFileSync(options.contractPath, "utf8"))
        : readYamlFile(options.contractPath);
      const { validateExchange } = await import("../contract/validate.js");
      const checked = validateExchange(spec, { method: data.request.method, url: prepared.url, headers: prepared.headers, body: contractBody(prepared.body) }, {
        status: response.status,
        headers: response.headers,
        body: response.bodyJson ?? response.bodyText,
      });
      for (const issue of checked.issues) {
        assertions.push({ name: `contract: ${issue.message}`, passed: issue.level !== "error", error: issue.level === "error" ? issue.message : undefined });
      }
    }

    for (const test of data.tests || []) {
      if (test.script) {
        if (options.scriptsEnabled === false) {
          assertions.push({ name: test.name, passed: false, error: "Scripts are disabled in Restricted Mode." });
        } else {
          await runScript(test.script, runtime);
        }
      } else if (test.expression) {
        try {
          await evaluateExpression(test.expression, runtime);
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
        const redactedActual = redactText(actual, secretValues());
        if (options.updateSnapshots || !fs.existsSync(snapPath)) {
          writeFileAtomic(snapPath, redactedActual);
          assertions.push({ name: `${test.name} (snapshot)`, passed: true });
        } else {
          const expected = fs.readFileSync(snapPath, "utf8");
          if (expected === redactedActual) assertions.push({ name: `${test.name} (snapshot)`, passed: true });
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
    const grpcFailed = Boolean(response.grpc && response.grpc.code !== 0 && !assertions.some((item) => item.passed));
    const passed = !failedAssert && !grpcFailed;
    const maskedLogs = logs.map((l) => redactText(l, secretValues()));
    const help = failedAssert
      ? explainError(new Error("assertion failed"), "X360_ASSERT")
      : grpcFailed
        ? explainError(new Error(response.grpc?.message || "gRPC call failed"), "X360_NETWORK")
        : undefined;
    const timeline = {
      resolvedUrl: response.timeline?.resolvedUrl || prepared.url,
      requestHeaders: redactHeaders(prepared.headers, secretValues()),
      redirects: response.timeline?.redirects || [],
      tls: response.timeline?.tls,
      timings: response.timeline?.timings || { totalMs: response.timeMs },
      retries: 0,
      variables: collectVariableSources(loaded.data.request.url, ctx),
    };

    return redactUnknown(
      maskResultSecrets(
        {
          name: data.name,
          relativePath: loaded.relativePath,
          filePath: loaded.filePath,
          line: loaded.line,
          method: prepared.method,
          url: prepared.url,
          status: response.status,
          timeMs: Date.now() - started,
          passed,
          error: failedAssert
            ? "One or more assertions failed"
            : grpcFailed
              ? `gRPC ${response.grpc?.status} (${response.grpc?.code}): ${response.grpc?.message}`
              : undefined,
          help,
          assertions,
          extracts,
          requestHeaders: maskHeaders(prepared.headers, secretValues()),
          response: {
            ...response,
            headers: maskHeaders(response.headers, secretValues()),
          },
          logs: maskedLogs,
          timeline,
        },
        secretValues(),
      ),
      secretValues(),
      options.redactionRules,
    );
  } catch (err) {
    const help = explainError(err);
    return redactUnknown(
      maskResultSecrets(
        {
          name: data.name,
          relativePath: loaded.relativePath,
          filePath: loaded.filePath,
          line: loaded.line,
          method: data.request.method,
          url: data.request.url,
          timeMs: Date.now() - started,
          passed: false,
          error: formatHelp(help, { filePath: loaded.filePath, line: loaded.line }),
          help,
          assertions,
          extracts,
          logs: logs.map((l) => redactText(l, secretValues())),
        },
        secretValues(),
      ),
      secretValues(),
      options.redactionRules,
    );
  }
}

function collectVariableSources(url: string, ctx: ResolveContext): VariableSource[] {
  const names = [...url.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((m) => m[1].trim());
  return names.map((name) => ({ name, scope: scopeOf(name, ctx) }));
}

function scopeOf(name: string, ctx: ResolveContext): VariableSource["scope"] {
  if (name === "iteration") return "iteration";
  return resolveVariable(name, ctx).scope;
}

function requestContext(ctx: ResolveContext, loaded: LoadedRequest, collection: LoadedCollection): ResolveContext {
  const folders = folderChain(loaded.folderPath, collection.folders);
  const folderValues: Record<string, string> = {};
  for (const folder of folders) Object.assign(folderValues, folder.data.variables || {});
  const scopes: VariableScope[] = [
    { scope: "runtime", values: ctx.vars },
    { scope: "request", values: { ...(loaded.data.variables || {}) } },
    { scope: "folder", values: folderValues },
    ...(ctx.scopes || []).filter((scope) => scope.scope !== "runtime"),
  ];
  return { ...ctx, scopes };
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
  noEnvironment = false,
): EnvironmentFile | undefined {
  if (noEnvironment || envName === "") return undefined;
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
  secretValues?: Record<string, string>,
): SecretStore {
  const names = new Set<string>(envFile?.secrets || []);
  const values: Record<string, string> = { ...dotenv };
  for (const name of names) {
    if (processEnv[name] !== undefined) values[name] = processEnv[name] as string;
    else if (dotenv[name] !== undefined) values[name] = dotenv[name];
  }
  for (const [name, value] of Object.entries(secretValues || {})) {
    names.add(name);
    values[name] = value;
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
  return redactHeaders(headers, secrets);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeHistory(rootDir: string, results: RequestRunResult[], secrets: string[], limit: number): void {
  const dir = path.join(rootDir, ".x360");
  const file = path.join(dir, "history.jsonl");
  const line = JSON.stringify({
    at: new Date().toISOString(),
    results: results.map((r) => ({
      name: r.name,
      method: r.method,
      url: redactText(r.url, secrets),
      status: r.status,
      passed: r.passed,
      timeMs: r.timeMs,
    })),
  });
  appendFileAtomic(file, redactText(line, secrets) + "\n");
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  if (lines.length > limit) writeFileAtomic(file, lines.slice(-limit).join("\n") + "\n");
}

function scriptUsesSendRequest(loaded: LoadedRequest, collection: LoadedCollection): boolean {
  const scripts = [
    loaded.data.scripts?.pre,
    loaded.data.scripts?.post,
    collection.collection.scripts?.pre,
    collection.collection.scripts?.post,
    ...(loaded.data.tests || []).map((test) => test.script),
  ];
  return scripts.some((script) => Boolean(script && script.includes("sendRequest")));
}

function mergeTls(base: RunOptions["http"] extends infer H ? (H extends { tls?: infer T } ? T : undefined) : undefined, requestTls: import("../types.js").TlsOptions | undefined) {
  const merged = { ...(base || {}), ...(requestTls || {}) };
  if (merged.pfxFile && !merged.passphrase) {
    merged.passphrase = process.env.X360_CLIENT_CERT_PASSPHRASE || process.env.CLIENT_CERT_PASSPHRASE;
  }
  return merged;
}

function contractBody(body: unknown): unknown {
  if (typeof body !== "string" || !body.trim()) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

function confineIterationData(collectionDir: string, cwd: string, reference: string): string {
  if (path.isAbsolute(reference)) {
    const roots = [collectionDir, cwd];
    const real = fs.existsSync(reference) ? fs.realpathSync(reference) : path.resolve(reference);
    const allowed = roots.map((root) => (fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root)));
    const inside = allowed.some((root) => {
      const relative = path.relative(root, real);
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    });
    if (!inside) throw new Error(`Iteration data resolves outside the collection or workspace: ${reference}`);
    return real;
  }
  return confineFile([collectionDir, cwd], reference, "Iteration data");
}

export { interpolate };

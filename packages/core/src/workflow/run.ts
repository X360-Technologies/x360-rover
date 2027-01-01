import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadCollection, readYamlFile } from "../format/yaml.js";
import { runCollection } from "../runner/run.js";
import { createRequestFacade, createResponseFacade, evaluateExpression } from "../script/sandbox.js";
import { getByJsonPath, stringifyExtracted } from "../vars/jsonpath.js";
import { loadIterationData } from "../data/iterations.js";
import { redactText, redactUnknown } from "../security/redact.js";
import { confineFile } from "../security/paths.js";
import { RoverError } from "../errors.js";
import { clampPoll } from "./parse.js";
import type { ExtractRule, RequestFile, RequestRunResult, RunOptions, RunSummary } from "../types.js";
import { findWorkflows, parseWorkflow, readWorkflow, resolveWorkflowPath, type WorkflowFile, type WorkflowStep } from "./parse.js";

export interface WorkflowRunOptions extends Omit<RunOptions, "collectionDir" | "requestFilter" | "requestPath"> {
  workflowPath: string;
  collectionDir?: string;
}

export async function runWorkflow(options: WorkflowRunOptions): Promise<RunSummary> {
  const workflowPath = resolveWorkflowPath(options.workflowPath);
  const workflow = readWorkflow(workflowPath);
  const collectionDir = options.collectionDir || findCollectionRoot(path.dirname(workflowPath));
  const roots = [collectionDir, options.cwd || process.cwd()];
  const started = Date.now();
  const vars: Record<string, string> = { ...(workflow.variables || {}), ...(options.envVars || {}) };
  const secretValues = workflowSecretValues(collectionDir, options);
  const results: RequestRunResult[] = [];
  let executions = 0;
  let failed = false;

  const runPhase = async (steps: WorkflowStep[], phase: string, stopOnFailure: boolean) => {
    let index = 0;
    while (index < steps.length) {
      const step = steps[index];
      if (options.signal?.aborted) break;
      const outcome = await runStep(step, phase, collectionDir, roots, workflow, vars, options, secretValues, () => {
        executions += 1;
        if (executions > (workflow.maxSteps || 100)) {
          throw new RoverError("X360_CONFIG", `Workflow exceeded maxSteps (${workflow.maxSteps || 100}).`);
        }
      });
      results.push(...outcome.results);
      if (outcome.results.some((item) => !item.passed && !item.skipped)) failed = true;
      if (stopOnFailure && workflow.failFast !== false && outcome.results.some((item) => !item.passed && !item.skipped)) break;
      const next = outcome.nextRequest;
      if (next) {
        const target = steps.findIndex((item) => item.name === next);
        if (target < 0) throw new RoverError("X360_CONFIG", `setNextRequest target "${next}" was not found`);
        index = target;
        continue;
      }
      index += 1;
    }
  };

  try {
    await runPhase(workflow.setup || [], "setup", true);
    if (!failed || workflow.failFast === false) await runPhase(workflow.steps, "step", true);
  } finally {
    await runPhase(workflow.teardown || [], "teardown", false);
  }

  const collection = loadCollection(collectionDir);
  const passed = results.filter((item) => item.passed && !item.skipped).length;
  const failedCount = results.filter((item) => !item.passed && !item.skipped).length;
  const skipped = results.filter((item) => item.skipped).length;
  return redactUnknown(
    {
      collection: `${collection.collection.name} / ${workflow.name}`,
      environment: options.envName,
      startedAt: new Date(started).toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      total: results.length,
      passed,
      failed: failedCount,
      skipped,
      results,
    },
    secretValues,
  );
}

export function previewWorkflow(collectionDir: string, workflowPath: string): {
  name: string;
  steps: Array<{ phase: string; name: string; request: string; host: string }>;
} {
  const resolved = resolveWorkflowPath(workflowPath);
  const workflow = readWorkflow(resolved);
  const roots = [collectionDir, process.cwd()];
  const baseUrl = loadCollection(collectionDir).collection.baseUrl || "";
  const rows: Array<{ phase: string; name: string; request: string; host: string }> = [];
  const add = (phase: string, steps: WorkflowStep[]) => {
    for (const step of steps) {
      let host = "";
      let request = step.request || "inline";
      if (step.inline?.url) host = hostOf(step.inline.url, baseUrl);
      else if (step.request) {
        const file = confineFile(roots, step.request, `Step "${step.name}" request`);
        const data = readYamlFile<RequestFile>(file);
        request = step.request;
        host = hostOf(data.request?.url || "", baseUrl);
      }
      rows.push({ phase, name: step.name, request, host });
    }
  };
  add("setup", workflow.setup || []);
  add("step", workflow.steps);
  add("teardown", workflow.teardown || []);
  return { name: workflow.name, steps: rows };
}

function hostOf(url: string, baseUrl: string): string {
  try {
    return new URL(url, baseUrl || undefined).host || url;
  } catch {
    return url;
  }
}

function workflowSecretValues(collectionDir: string, options: WorkflowRunOptions): string[] {
  const values = new Set<string>(Object.values(options.secretValues || {}).filter((value) => value.length >= 3));
  try {
    const collection = loadCollection(collectionDir);
    for (const env of collection.environments) {
      for (const name of env.secrets || []) {
        const value = options.secretValues?.[name] || process.env[name];
        if (value && value.length >= 3) values.add(value);
      }
    }
  } catch {
    // Collection load errors surface later when a step runs.
  }
  return [...values];
}

async function runStep(
  step: WorkflowStep,
  phase: string,
  collectionDir: string,
  roots: string[],
  workflow: WorkflowFile,
  vars: Record<string, string>,
  options: WorkflowRunOptions,
  secretValues: string[],
  count: () => void,
): Promise<{ results: RequestRunResult[]; nextRequest?: string }> {
  const results: RequestRunResult[] = [];
  const needsScripts = Boolean(step.when || step.skip || step.poll || step.retryUntil || step.tests?.some((test) => test.expression));
  if (needsScripts && options.scriptsEnabled === false) {
    results.push(failedStep(step, phase, "This workflow needs trusted scripts. when, skip, and poll expressions are disabled in Restricted Mode."));
    return { results };
  }
  const iterations = loopValues(step, vars, roots, workflow.maxLoopIterations || 25);
  const expressionVars = varsForExpressions(vars, collectionDir, options);
  for (const iteration of iterations) {
    const stepVars = { ...vars, ...(step.vars || {}), ...iteration };
    const checkVars = { ...expressionVars, ...(step.vars || {}), ...iteration };
    if (step.when && !(await check(step.when, checkVars, undefined))) {
      results.push(skipped(step, phase, "when"));
      continue;
    }
    if (step.skip && (await check(step.skip, checkVars, undefined))) {
      results.push(skipped(step, phase, "skip"));
      continue;
    }
    const poll = step.poll || step.retryUntil ? clampPoll((step.poll || step.retryUntil)!) : undefined;
    const deadline = Date.now() + (poll?.timeoutMs || 0);
    let interval = poll?.intervalMs || 200;
    let attempts = 0;
    let last: RequestRunResult | undefined;
    for (;;) {
      count();
      attempts += 1;
      last = await execute(step, phase, collectionDir, roots, stepVars, options, secretValues);
      applyExtracts(step.extract || [], last, vars, secretValues);
      applyRequestExtracts(step, collectionDir, roots, last, vars, secretValues);
      if (step.vars) {
        for (const [key, value] of Object.entries(step.vars)) vars[key] = stepVars[key] || value;
      }
      for (const [key, value] of Object.entries(iteration)) vars[key] = value;
      const untilOk = poll ? await check(poll.until, { ...checkVars, ...varsForExpressions(vars, collectionDir, options) }, last) : last.passed;
      if (poll) last.pollAttempts = attempts;
      if (!poll || untilOk || Date.now() >= deadline) {
        if (poll && !untilOk) {
          last.passed = false;
          last.error = `${step.name} did not match ${poll.until} before the timeout`;
        }
        results.push(last);
        break;
      }
      await sleep(interval);
      interval = Math.min(60_000, Math.round(interval * (poll.backoff || 1)));
    }
    if (last?.nextRequest) return { results, nextRequest: last.nextRequest };
  }
  return { results };
}

async function execute(
  step: WorkflowStep,
  phase: string,
  collectionDir: string,
  roots: string[],
  vars: Record<string, string>,
  options: WorkflowRunOptions,
  secretValues: string[],
): Promise<RequestRunResult> {
  let requestPath = step.request ? confineFile(roots, step.request, `Step "${step.name}" request`) : "";
  let temp: string | undefined;
  if (step.inline) {
    temp = path.join(os.tmpdir(), `x360-workflow-${Date.now()}-${Math.random().toString(16).slice(2)}.x360.yaml`);
    const file: RequestFile = {
      kind: "request",
      name: step.name,
      request: step.inline,
      tests: step.tests,
    };
    fs.writeFileSync(temp, JSON.stringify(file));
    requestPath = temp;
  }
  try {
    const summary = await runCollection({
      ...options,
      collectionDir,
      requestPath,
      envVars: vars,
      history: false,
      bail: false,
    });
    const result = summary.results[0];
    if (!result) throw new RoverError("X360_CONFIG", `Workflow step "${step.name}" did not run ${step.request || "inline request"}`);
    result.name = `${phase}: ${step.name}`;
    if (step.tests?.length && result.response) {
      for (const test of step.tests) {
        if (!test.expression) continue;
        try {
          await evaluateExpression(test.expression, {
            req: createRequestFacade({ method: "GET", url: result.url }),
            res: createResponseFacade(result.response),
            vars: varsForExpressions(vars, collectionDir, options),
            logs: [],
            tests: [],
          }, 5000);
          result.assertions.push({ name: test.name, passed: true });
        } catch (err) {
          result.assertions.push({ name: test.name, passed: false, error: err instanceof Error ? err.message : String(err) });
          result.passed = false;
        }
      }
    }
    result.extracts = redactUnknown(result.extracts || {}, secretValues);
    return result;
  } finally {
    if (temp) fs.rmSync(temp, { force: true });
  }
}

function loopValues(step: WorkflowStep, vars: Record<string, string>, roots: string[], max: number): Array<Record<string, string>> {
  if (!step.loop) return [{}];
  const alias = step.loop.as || "item";
  let items: unknown[] = [];
  if (step.loop.data) {
    items = loadIterationData(confineFile(roots, step.loop.data, "Loop data"));
  } else if (step.loop.from) {
    const raw = vars[step.loop.from] ?? "";
    try {
      const parsed = JSON.parse(raw) as unknown;
      items = Array.isArray(parsed) ? parsed : [];
    } catch {
      items = [];
    }
  }
  if (items.length > max) throw new RoverError("X360_CONFIG", `Workflow loop exceeded maxLoopIterations (${max}).`);
  return items.map((item, index) => ({
    [alias]: typeof item === "string" ? item : JSON.stringify(item),
    [`${alias}Index`]: String(index),
  }));
}

function applyRequestExtracts(
  step: WorkflowStep,
  collectionDir: string,
  roots: string[],
  result: RequestRunResult,
  vars: Record<string, string>,
  secretValues: string[],
): void {
  if (!step.request || !result.response) return;
  const file = readYamlFile<RequestFile>(confineFile(roots, step.request, `Step "${step.name}" request`));
  applyExtracts(file.extract || [], result, vars, secretValues);
}

function applyExtracts(rules: ExtractRule[], result: RequestRunResult, vars: Record<string, string>, secretValues: string[]): void {
  if (!result.response) return;
  for (const rule of rules) {
    const response = result.response;
    let value = "";
    if (rule.from === "status") value = String(response.status);
    else if (rule.from === "header") value = response.headers[(rule.header || rule.path || "").toLowerCase()] || "";
    else {
      const source = response.bodyJson !== undefined ? response.bodyJson : response.bodyText;
      value = stringifyExtracted(rule.path ? getByJsonPath(source, rule.path) : source);
    }
    vars[rule.name] = value;
    result.extracts[rule.name] = redactText(value, secretValues);
  }
}

async function check(expression: string, vars: Record<string, string>, result: RequestRunResult | undefined): Promise<boolean> {
  try {
    await evaluateExpression(expression, {
      req: createRequestFacade({ method: "GET", url: result?.url || "http://workflow.local" }),
      res: result?.response ? createResponseFacade(result.response) : undefined,
      vars,
      logs: [],
      tests: [],
    }, 5000);
    return true;
  } catch {
    return false;
  }
}

function varsForExpressions(vars: Record<string, string>, collectionDir: string, options: WorkflowRunOptions): Record<string, string> {
  const allowed = new Set<string>();
  try {
    const collection = loadCollection(collectionDir);
    for (const env of collection.environments) for (const name of env.secrets || []) allowed.add(name);
  } catch {
    // Keep expression vars limited to the workflow values when the collection cannot be read.
  }
  const out = { ...vars };
  for (const name of Object.keys(options.secretValues || {})) {
    if (!allowed.has(name)) delete out[name];
  }
  for (const name of allowed) {
    if (options.secretValues?.[name]) out[name] = options.secretValues[name];
  }
  return out;
}

function failedStep(step: WorkflowStep, phase: string, error: string): RequestRunResult {
  return {
    name: `${phase}: ${step.name}`,
    relativePath: step.request || step.name,
    method: "WORKFLOW",
    url: "",
    timeMs: 0,
    passed: false,
    error,
    assertions: [{ name: "trusted scripts", passed: false, error }],
    extracts: {},
    logs: [],
  };
}

function skipped(step: WorkflowStep, phase: string, reason: string): RequestRunResult {
  return {
    name: `${phase}: ${step.name}`,
    relativePath: step.request || step.name,
    method: "WORKFLOW",
    url: "",
    timeMs: 0,
    passed: true,
    skipped: true,
    assertions: [{ name: reason, passed: true }],
    extracts: {},
    logs: [`Skipped because ${reason} did not match`],
  };
}

function findCollectionRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "x360.collection.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new RoverError("X360_CONFIG", `Could not find x360.collection.yaml above ${start}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function workflowTimeline(summary: RunSummary, secretValues: string[] = []): string {
  return redactText(
    summary.results
      .map((result) => {
        const extracts = Object.entries(result.extracts || {})
          .map(([name, value]) => `${name}=${value}`)
          .join(", ");
        const mark = result.skipped ? "SKIP" : result.passed ? "PASS" : "FAIL";
        const attempts = result.pollAttempts ? `  attempts ${result.pollAttempts}` : "";
        return `${mark}  ${result.name}  ${result.status ?? ""}  ${result.timeMs}ms${attempts}${extracts ? `  ${extracts}` : ""}`;
      })
      .join("\n"),
    secretValues,
  );
}

export { readWorkflow, findWorkflows, resolveWorkflowPath, parseWorkflow, clampPoll };
export type { WorkflowFile, WorkflowStep };

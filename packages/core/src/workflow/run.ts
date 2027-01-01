import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadCollection, readYamlFile } from "../format/yaml.js";
import { runCollection } from "../runner/run.js";
import { createRequestFacade, createResponseFacade, evaluateExpression } from "../script/sandbox.js";
import { getByJsonPath, stringifyExtracted } from "../vars/jsonpath.js";
import { loadIterationData } from "../data/iterations.js";
import { redactText, redactUnknown } from "../security/redact.js";
import { RoverError } from "../errors.js";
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
  const started = Date.now();
  const vars: Record<string, string> = { ...(workflow.variables || {}), ...(options.envVars || {}) };
  const results: RequestRunResult[] = [];
  let executions = 0;
  let failed = false;

  const runPhase = async (steps: WorkflowStep[], phase: string, stopOnFailure: boolean) => {
    let index = 0;
    while (index < steps.length) {
      const step = steps[index];
      if (options.signal?.aborted) break;
      const outcome = await runStep(step, phase, collectionDir, workflow, vars, options, () => {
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
    Object.values(options.secretValues || {}),
  );
}

async function runStep(
  step: WorkflowStep,
  phase: string,
  collectionDir: string,
  workflow: WorkflowFile,
  vars: Record<string, string>,
  options: WorkflowRunOptions,
  count: () => void,
): Promise<{ results: RequestRunResult[]; nextRequest?: string }> {
  const results: RequestRunResult[] = [];
  const iterations = loopValues(step, vars, collectionDir, workflow.maxLoopIterations || 25);
  for (const iteration of iterations) {
    const stepVars = { ...vars, ...(step.vars || {}), ...iteration };
    if (step.when && !(await check(step.when, stepVars, undefined))) {
      results.push(skipped(step, phase, "when"));
      continue;
    }
    if (step.skip && (await check(step.skip, stepVars, undefined))) {
      results.push(skipped(step, phase, "skip"));
      continue;
    }
    const poll = step.poll || step.retryUntil;
    const deadline = Date.now() + (poll?.timeoutMs || 0);
    let interval = poll?.intervalMs || 200;
    let last: RequestRunResult | undefined;
    for (;;) {
      count();
      last = await execute(step, phase, collectionDir, stepVars, options);
      applyExtracts(step.extract || [], last, vars);
      Object.assign(vars, last.extracts || {});
      if (step.vars) {
        for (const [key, value] of Object.entries(step.vars)) vars[key] = stepVars[key] || value;
      }
      for (const [key, value] of Object.entries(iteration)) vars[key] = value;
      const untilOk = poll ? await check(poll.until, vars, last) : last.passed;
      if (!poll || untilOk || Date.now() >= deadline) {
        if (poll && !untilOk) {
          last.passed = false;
          last.error = `${step.name} did not match ${poll.until} before the timeout`;
        }
        results.push(last);
        break;
      }
      await sleep(interval);
      interval = Math.round(interval * (poll.backoff || 1));
    }
    if (last?.nextRequest) return { results, nextRequest: last.nextRequest };
  }
  return { results };
}

async function execute(
  step: WorkflowStep,
  phase: string,
  collectionDir: string,
  vars: Record<string, string>,
  options: WorkflowRunOptions,
): Promise<RequestRunResult> {
  let requestPath = step.request ? path.resolve(collectionDir, step.request) : "";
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
            vars,
            logs: [],
            tests: [],
          });
          result.assertions.push({ name: test.name, passed: true });
        } catch (err) {
          result.assertions.push({ name: test.name, passed: false, error: err instanceof Error ? err.message : String(err) });
          result.passed = false;
        }
      }
    }
    result.extracts = redactUnknown(result.extracts || {}, Object.values(options.secretValues || {}));
    return result;
  } finally {
    if (temp) fs.rmSync(temp, { force: true });
  }
}

function loopValues(step: WorkflowStep, vars: Record<string, string>, collectionDir: string, max: number): Array<Record<string, string>> {
  if (!step.loop) return [{}];
  const alias = step.loop.as || "item";
  let items: unknown[] = [];
  if (step.loop.data) {
    items = loadIterationData(path.resolve(collectionDir, step.loop.data));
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

function applyExtracts(rules: ExtractRule[], result: RequestRunResult, vars: Record<string, string>): void {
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
    result.extracts[rule.name] = redactText(value);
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
    });
    return true;
  } catch {
    return false;
  }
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

export function workflowTimeline(summary: RunSummary): string {
  return summary.results
    .map((result) => {
      const extracts = Object.entries(result.extracts || {})
        .map(([name, value]) => `${name}=${value}`)
        .join(", ");
      const mark = result.skipped ? "SKIP" : result.passed ? "PASS" : "FAIL";
      return `${mark}  ${result.name}  ${result.status ?? ""}  ${result.timeMs}ms${extracts ? `  ${extracts}` : ""}`;
    })
    .join("\n");
}

export { readWorkflow, findWorkflows, resolveWorkflowPath, parseWorkflow };
export type { WorkflowFile, WorkflowStep };

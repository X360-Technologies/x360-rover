import fs from "node:fs";
import path from "node:path";
import { parseYamlSafe } from "../security/yaml-safe.js";
import { RoverError } from "../errors.js";
import type { ExtractRule, RequestConfig, TestCase } from "../types.js";

export interface WorkflowPoll {
  until: string;
  timeoutMs?: number;
  intervalMs?: number;
  backoff?: number;
}

export interface WorkflowLoop {
  from?: string;
  data?: string;
  as?: string;
}

export interface WorkflowStep {
  name: string;
  request?: string;
  inline?: RequestConfig;
  vars?: Record<string, string>;
  extract?: ExtractRule[];
  tests?: TestCase[];
  when?: string;
  skip?: string;
  poll?: WorkflowPoll;
  retryUntil?: WorkflowPoll;
  loop?: WorkflowLoop;
}

export interface WorkflowFile {
  kind: "workflow";
  name: string;
  failFast?: boolean;
  maxSteps?: number;
  maxLoopIterations?: number;
  variables?: Record<string, string>;
  setup?: WorkflowStep[];
  steps: WorkflowStep[];
  teardown?: WorkflowStep[];
}

export const WORKFLOW_FILE = "x360.workflow.yaml";

export function parseWorkflow(text: string, filePath = "workflow.yaml"): WorkflowFile {
  const raw = parseYamlSafe<WorkflowFile & { workflow?: WorkflowFile }>(text, filePath);
  const data = raw.workflow && !raw.steps ? raw.workflow : raw;
  if (!data || typeof data !== "object") throw new RoverError("X360_CONFIG", `${filePath} is not a workflow`);
  const steps = Array.isArray(data.steps) ? data.steps : [];
  if (!steps.length && !(data.setup || []).length) {
    throw new RoverError("X360_CONFIG", `${filePath} needs at least one step`);
  }
  const workflow: WorkflowFile = {
    kind: "workflow",
    name: data.name || path.basename(filePath),
    failFast: data.failFast !== false,
    maxSteps: clamp(data.maxSteps, 100, 1, 500),
    maxLoopIterations: clamp(data.maxLoopIterations, 25, 1, 200),
    variables: data.variables || {},
    setup: normalizeSteps(data.setup || [], filePath),
    steps: normalizeSteps(steps, filePath),
    teardown: normalizeSteps(data.teardown || [], filePath),
  };
  return workflow;
}

export function readWorkflow(filePath: string): WorkflowFile {
  return parseWorkflow(fs.readFileSync(filePath, "utf8"), filePath);
}

export function findWorkflows(collectionDir: string): string[] {
  const found: string[] = [];
  const rootFile = path.join(collectionDir, WORKFLOW_FILE);
  if (fs.existsSync(rootFile)) found.push(rootFile);
  const dir = path.join(collectionDir, "workflows");
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.endsWith(".yaml") || name.endsWith(".yml") || name.endsWith(".workflow.yaml")) {
        found.push(path.join(dir, name));
      }
    }
  }
  for (const name of fs.readdirSync(collectionDir)) {
    if (name.endsWith(".workflow.yaml") || name.endsWith(".workflow.yml")) found.push(path.join(collectionDir, name));
  }
  return [...new Set(found)];
}

export function resolveWorkflowPath(target: string, workflowName?: string): string {
  const resolved = path.resolve(target);
  if (workflowName) {
    const collection = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
    const match = findWorkflows(collection).find((file) => {
      const base = path.basename(file).replace(/\.ya?ml$/, "");
      return base === workflowName || base === `${workflowName}.workflow` || readWorkflow(file).name === workflowName;
    });
    if (!match) throw new RoverError("X360_CONFIG", `Workflow "${workflowName}" was not found in ${collection}`);
    return match;
  }
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;
  const nested = path.join(resolved, WORKFLOW_FILE);
  if (fs.existsSync(nested)) return nested;
  throw new RoverError("X360_CONFIG", `No workflow file at ${target}`);
}

function normalizeSteps(steps: WorkflowStep[], filePath: string): WorkflowStep[] {
  return steps.map((step, index) => {
    if (!step || typeof step !== "object") throw new RoverError("X360_CONFIG", `${filePath} step ${index + 1} is invalid`);
    if (!step.request && !step.inline) throw new RoverError("X360_CONFIG", `${filePath} step "${step.name || index + 1}" needs request or inline`);
    return {
      ...step,
      name: step.name || `Step ${index + 1}`,
      poll: step.poll ? clampPoll(step.poll) : undefined,
      retryUntil: step.retryUntil ? clampPoll(step.retryUntil) : undefined,
    };
  });
}

export function clampPoll(poll: WorkflowPoll): WorkflowPoll {
  return {
    until: poll.until,
    timeoutMs: clamp(poll.timeoutMs, 10_000, 1, 600_000),
    intervalMs: clamp(poll.intervalMs, 200, 100, 60_000),
    backoff: clampFloat(poll.backoff, 1, 1, 10),
  };
}

function clampFloat(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

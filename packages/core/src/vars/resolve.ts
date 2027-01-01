import type { SecretStore, VariableSource } from "../types.js";
import { redactText, redactUnknown } from "../security/redact.js";
import { RoverError } from "../errors.js";

const VAR_OPEN = "{{";
const VAR_CLOSE = "}}";

export interface VariableScope {
  scope: VariableSource["scope"];
  values: Record<string, string>;
  secrets?: Set<string>;
}

export interface ResolveContext {
  vars: Record<string, string>;
  secrets: SecretStore;
  processEnv: NodeJS.ProcessEnv;
  strictVars?: boolean;
  /** Highest precedence first. When omitted, lookup uses the legacy vars map. */
  scopes?: VariableScope[];
  responses?: Record<string, { status?: number; body?: unknown; headers?: Record<string, string> }>;
}

export interface ResolvedVariable {
  name: string;
  value?: string;
  scope: VariableSource["scope"];
  secret: boolean;
}

export function interpolate(input: string, ctx: ResolveContext, depth = 0, seen: string[] = []): string {
  if (!input) return input;
  if (depth > 10) {
    throw new RoverError("X360_VAR_CIRCULAR", `Circular variable reference: ${seen.join(" -> ") || input}`);
  }
  const missing: string[] = [];
  let replaced = "";
  let cursor = 0;
  while (cursor < input.length) {
    let start = input.indexOf(VAR_OPEN, cursor);
    if (start < 0) {
      replaced += input.slice(cursor);
      break;
    }
    const end = input.indexOf(VAR_CLOSE, start + VAR_OPEN.length);
    if (end < 0) {
      replaced += input.slice(cursor);
      break;
    }
    const nested = input.lastIndexOf(VAR_OPEN, end);
    if (nested > start) start = nested;
    const raw = input.slice(start + VAR_OPEN.length, end);
    const key = raw.trim();
    replaced += input.slice(cursor, start);
    if (!key || raw.includes("}")) {
      replaced += input.slice(start, end + VAR_CLOSE.length);
      cursor = end + VAR_CLOSE.length;
      continue;
    }
    if (seen.includes(key)) {
      throw new RoverError("X360_VAR_CIRCULAR", `Circular variable reference: ${[...seen, key].join(" -> ")}`);
    }
    const value = lookupPath(key, ctx);
    if (value === undefined) {
      missing.push(key);
      replaced += ctx.strictVars ? `{{${key}}}` : "";
    } else if (value === `{{${key}}}`) {
      replaced += value;
    } else if (containsVariable(value)) {
      replaced += interpolate(value, ctx, depth + 1, [...seen, key]);
    } else {
      replaced += value;
    }
    cursor = end + VAR_CLOSE.length;
  }
  if (ctx.strictVars && missing.length) {
    throw new RoverError("X360_VAR_MISSING", `Missing variable${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  }
  return replaced;
}

function containsVariable(input: string): boolean {
  const start = input.indexOf(VAR_OPEN);
  return start >= 0 && input.indexOf(VAR_CLOSE, start + VAR_OPEN.length) >= 0;
}

export function lookup(key: string, ctx: ResolveContext): string | undefined {
  return resolveVariable(key, ctx).value;
}

export function resolveVariable(key: string, ctx: ResolveContext): ResolvedVariable {
  if (key.startsWith("process.env.")) {
    const envKey = key.slice("process.env.".length);
    return { name: key, value: readSecretOrEnv(envKey, ctx), scope: "process", secret: true };
  }
  if (key.startsWith("secret:")) {
    const envKey = key.slice("secret:".length).trim();
    return { name: key, value: readSecretOrEnv(envKey, ctx), scope: "secret", secret: true };
  }
  const chained = resolveResponseRef(key, ctx);
  if (chained !== undefined) return { name: key, value: chained, scope: "runtime", secret: false };
  if (ctx.scopes?.length) {
    for (const scope of ctx.scopes) {
      if (scope.secrets?.has(key)) {
        const value = readSecretOrEnv(key, ctx);
        return { name: key, value, scope: scope.scope, secret: true };
      }
      if (Object.prototype.hasOwnProperty.call(scope.values, key)) {
        return { name: key, value: scope.values[key], scope: scope.scope, secret: false };
      }
    }
    if (ctx.secrets.names.has(key) || Object.prototype.hasOwnProperty.call(ctx.secrets.values, key)) {
      return { name: key, value: readSecretOrEnv(key, ctx), scope: "secret", secret: true };
    }
    if (ctx.processEnv[key] !== undefined) {
      return { name: key, value: ctx.processEnv[key], scope: "process", secret: false };
    }
    return { name: key, scope: "missing", secret: false };
  }
  if (Object.prototype.hasOwnProperty.call(ctx.vars, key)) {
    return { name: key, value: ctx.vars[key], scope: key === "iteration" ? "iteration" : "environment", secret: false };
  }
  if (ctx.secrets.names.has(key) || Object.prototype.hasOwnProperty.call(ctx.secrets.values, key)) {
    return { name: key, value: readSecretOrEnv(key, ctx), scope: "secret", secret: true };
  }
  if (ctx.processEnv[key] !== undefined) {
    return { name: key, value: ctx.processEnv[key], scope: "process", secret: false };
  }
  return { name: key, scope: "missing", secret: false };
}

function lookupPath(key: string, ctx: ResolveContext): string | undefined {
  const direct = lookup(key, ctx);
  if (direct !== undefined || (!key.includes(".") && !key.includes("["))) return direct;
  const root = key.split(/[.[]/, 1)[0];
  const raw = lookup(root, ctx);
  if (raw === undefined) return undefined;
  try {
    let current: unknown = JSON.parse(raw);
    const tokens = key.slice(root.length).match(/\.([A-Za-z_][\w]*)|\[(\d+)\]/g) || [];
    for (const token of tokens) {
      if (current == null || typeof current !== "object") return `{{${key}}}`;
      if (token.startsWith(".")) current = (current as Record<string, unknown>)[token.slice(1)];
      else current = (current as unknown[])[Number(token.slice(1, -1))];
    }
    if (current === undefined) return `{{${key}}}`;
    return typeof current === "string" ? current : JSON.stringify(current);
  } catch {
    return undefined;
  }
}

function resolveResponseRef(key: string, ctx: ResolveContext): string | undefined {
  const marker = ".response.";
  const at = key.indexOf(marker);
  if (at < 0 || !ctx.responses) return undefined;
  const name = key.slice(0, at);
  const rest = key.slice(at + marker.length);
  const response = ctx.responses[name];
  if (!response) return undefined;
  if (rest === "status" || rest === "code") return response.status === undefined ? undefined : String(response.status);
  if (rest.startsWith("headers.")) return response.headers?.[rest.slice(8).toLowerCase()];
  if (rest.startsWith("body.")) {
    const path = rest.slice(5);
    const value = getPath(response.body, path);
    return value === undefined ? undefined : typeof value === "string" ? value : JSON.stringify(value);
  }
  return undefined;
}

function getPath(value: unknown, path: string): unknown {
  const parts = path.replace(/^\$\.?/, "").split(".").filter(Boolean);
  let current = value;
  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function readSecretOrEnv(envKey: string, ctx: ResolveContext): string | undefined {
  if (ctx.secrets.values[envKey] !== undefined) return ctx.secrets.values[envKey];
  return ctx.processEnv[envKey];
}

export function interpolateRecord(
  record: Record<string, string>,
  ctx: ResolveContext,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    out[k] = interpolate(v, ctx);
  }
  return out;
}

export function collectSecretValues(ctx: ResolveContext): string[] {
  const values = new Set<string>();
  for (const v of Object.values(ctx.secrets.values)) {
    if (v && v.length >= 3) values.add(v);
  }
  for (const name of ctx.secrets.names) {
    const v = ctx.secrets.values[name] ?? ctx.processEnv[name];
    if (v && v.length >= 3) values.add(v);
  }
  return [...values];
}

export function maskSecrets(text: string, secretValues: string[]): string {
  return redactText(text, secretValues);
}

export function maskUnknownSecretsInObject<T>(value: T, secretValues: string[]): T {
  return JSON.parse(maskSecrets(JSON.stringify(value), secretValues)) as T;
}

export function maskResultSecrets<T>(value: T, secretValues: string[]): T {
  return redactUnknown(value, secretValues);
}

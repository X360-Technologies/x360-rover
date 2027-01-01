import type { SecretStore } from "../types.js";
import { redactText, redactUnknown } from "../security/redact.js";
import { RoverError } from "../errors.js";

const VAR_OPEN = "{{";
const VAR_CLOSE = "}}";

export interface ResolveContext {
  vars: Record<string, string>;
  secrets: SecretStore;
  processEnv: NodeJS.ProcessEnv;
  strictVars?: boolean;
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
    const start = input.indexOf(VAR_OPEN, cursor);
    if (start < 0) {
      replaced += input.slice(cursor);
      break;
    }
    const end = input.indexOf(VAR_CLOSE, start + VAR_OPEN.length);
    if (end < 0) {
      replaced += input.slice(cursor);
      break;
    }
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
    const value = lookup(key, ctx);
    if (value === undefined) {
      missing.push(key);
      replaced += ctx.strictVars ? `{{${key}}}` : "";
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
  if (key.startsWith("process.env.")) {
    const envKey = key.slice("process.env.".length);
    return readSecretOrEnv(envKey, ctx);
  }
  if (key.startsWith("secret:")) {
    const envKey = key.slice("secret:".length).trim();
    return readSecretOrEnv(envKey, ctx);
  }
  if (Object.prototype.hasOwnProperty.call(ctx.vars, key)) {
    return ctx.vars[key];
  }
  if (ctx.secrets.names.has(key) || Object.prototype.hasOwnProperty.call(ctx.secrets.values, key)) {
    return ctx.secrets.values[key] ?? ctx.processEnv[key];
  }
  if (ctx.processEnv[key] !== undefined) {
    return ctx.processEnv[key];
  }
  return undefined;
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

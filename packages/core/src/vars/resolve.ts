import type { SecretStore } from "../types.js";

const VAR_RE = /\{\{\s*([^}]+?)\s*\}\}/g;

export interface ResolveContext {
  vars: Record<string, string>;
  secrets: SecretStore;
  processEnv: NodeJS.ProcessEnv;
  strictVars?: boolean;
}

export function interpolate(input: string, ctx: ResolveContext, depth = 0, seen: string[] = []): string {
  if (!input) return input;
  if (depth > 10) {
    throw new Error(`Circular variable reference: ${seen.join(" -> ") || input}`);
  }
  const missing: string[] = [];
  const replaced = input.replace(VAR_RE, (_m, raw: string) => {
    const key = String(raw).trim();
    if (seen.includes(key)) {
      throw new Error(`Circular variable reference: ${[...seen, key].join(" -> ")}`);
    }
    const value = lookup(key, ctx);
    if (value === undefined) {
      missing.push(key);
      return ctx.strictVars ? `{{${key}}}` : "";
    }
    if (VAR_RE.test(value)) {
      VAR_RE.lastIndex = 0;
      return interpolate(value, ctx, depth + 1, [...seen, key]);
    }
    VAR_RE.lastIndex = 0;
    return value;
  });
  if (ctx.strictVars && missing.length) {
    throw new Error(`Missing variable${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  }
  VAR_RE.lastIndex = 0;
  return replaced;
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
  if (!text) return text;
  let out = text;
  const sorted = [...secretValues].sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    if (!secret) continue;
    out = out.split(secret).join("***");
  }
  return out;
}

export function maskUnknownSecretsInObject<T>(value: T, secretValues: string[]): T {
  return JSON.parse(maskSecrets(JSON.stringify(value), secretValues)) as T;
}

export function maskResultSecrets<T>(value: T, secretValues: string[]): T {
  if (!secretValues.length) return value;
  return maskUnknownSecretsInObject(value, secretValues);
}

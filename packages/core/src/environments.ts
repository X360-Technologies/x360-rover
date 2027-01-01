import fs from "node:fs";
import path from "node:path";
import type { EnvironmentFile, EnvironmentVariable, GlobalsFile } from "./types.js";
import { loadCollection, readYamlFile, saveEnvironment, writeYamlFile } from "./format/yaml.js";
import { parseDotenv } from "./vars/dotenv.js";
import { RoverError } from "./errors.js";

export const GLOBALS_FILE = "x360.globals.yaml";
export const VARIABLE_PRECEDENCE = [
  "runtime",
  "request",
  "folder",
  "environment",
  "collection",
  "global",
  "process",
] as const;

const ENV_NAME = /^[A-Za-z0-9._-]+$/;
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

export function environmentFilePath(rootDir: string, name: string): string {
  assertEnvironmentName(name);
  return path.join(rootDir, "environments", `${name}.yaml`);
}

export function assertEnvironmentName(name: string): void {
  if (!ENV_NAME.test(name) || name === "." || name === "..") {
    throw new RoverError("X360_CONFIG", `Environment name "${name}" is not valid`);
  }
}

export function assertVariableName(name: string): void {
  if (!VAR_NAME.test(name)) {
    throw new RoverError("X360_CONFIG", `Variable name "${name}" is not valid`);
  }
}

export function normalizeEnvironment(env: EnvironmentFile): EnvironmentFile {
  const entries = entriesFrom(env);
  const variables: Record<string, string> = {};
  const secrets: string[] = [];
  for (const entry of entries) {
    if (entry.enabled === false) continue;
    if (entry.secret) secrets.push(entry.name);
    else if (entry.value !== undefined) variables[entry.name] = entry.value;
  }
  return {
    kind: "environment",
    name: env.name,
    variables,
    secrets,
    entries,
  };
}

export function entriesFrom(env: Pick<EnvironmentFile, "variables" | "secrets" | "entries">): EnvironmentVariable[] {
  if (env.entries) {
    return env.entries.map((entry) => ({
      name: entry.name,
      value: entry.secret ? undefined : entry.value ?? "",
      secret: Boolean(entry.secret),
      description: entry.description || "",
      enabled: entry.enabled !== false,
    }));
  }
  const entries: EnvironmentVariable[] = [];
  for (const [name, value] of Object.entries(env.variables || {})) {
    entries.push({ name, value, secret: false, description: "", enabled: true });
  }
  for (const name of env.secrets || []) {
    if (!entries.some((entry) => entry.name === name)) {
      entries.push({ name, secret: true, description: "", enabled: true });
    }
  }
  return entries;
}

export function enabledValues(entries: EnvironmentVariable[]): { values: Record<string, string>; secrets: Set<string> } {
  const values: Record<string, string> = {};
  const secrets = new Set<string>();
  for (const entry of entries) {
    if (entry.enabled === false) continue;
    if (entry.secret) secrets.add(entry.name);
    else values[entry.name] = entry.value ?? "";
  }
  return { values, secrets };
}

export function listEnvironments(rootDir: string): EnvironmentFile[] {
  return loadCollection(rootDir).environments.map((env) => normalizeEnvironment(env));
}

export function readEnvironment(rootDir: string, name: string): EnvironmentFile {
  const file = environmentFilePath(rootDir, name);
  if (!fs.existsSync(file)) {
    const loaded = loadCollection(rootDir).environments.find((env) => env.name === name);
    if (!loaded) throw new RoverError("X360_CONFIG", `Environment "${name}" was not found`);
    return normalizeEnvironment(loaded);
  }
  const env = readYamlFile<EnvironmentFile>(file);
  env.name = env.name || name;
  return normalizeEnvironment(env);
}

export function writeEnvironment(rootDir: string, env: EnvironmentFile): EnvironmentFile {
  assertEnvironmentName(env.name);
  for (const entry of env.entries || []) {
    assertVariableName(entry.name);
  }
  const normalized = normalizeEnvironment({ ...env, kind: "environment" });
  for (const entry of normalized.entries || []) assertVariableName(entry.name);
  const disk: EnvironmentFile = {
    kind: "environment",
    name: normalized.name,
    variables: normalized.variables,
    secrets: normalized.secrets,
    entries: (normalized.entries || []).map((entry) => ({
      name: entry.name,
      secret: Boolean(entry.secret),
      description: entry.description || "",
      enabled: entry.enabled !== false,
      ...(entry.secret ? {} : { value: entry.value ?? "" }),
    })),
  };
  saveEnvironment(rootDir, disk);
  return normalized;
}

export function createEnvironment(rootDir: string, name: string): EnvironmentFile {
  assertEnvironmentName(name);
  const file = environmentFilePath(rootDir, name);
  if (fs.existsSync(file)) throw new RoverError("X360_CONFIG", `Environment "${name}" already exists`);
  return writeEnvironment(rootDir, { kind: "environment", name, variables: {}, secrets: [], entries: [] });
}

export function duplicateEnvironment(rootDir: string, from: string, to: string): EnvironmentFile {
  const source = readEnvironment(rootDir, from);
  return writeEnvironment(rootDir, { ...source, name: to });
}

export function renameEnvironment(rootDir: string, from: string, to: string): EnvironmentFile {
  const source = readEnvironment(rootDir, from);
  const written = writeEnvironment(rootDir, { ...source, name: to });
  const previous = findEnvironmentFile(rootDir, from);
  if (previous && path.resolve(previous) !== path.resolve(environmentFilePath(rootDir, to))) {
    fs.unlinkSync(previous);
  }
  return written;
}

export function deleteEnvironment(rootDir: string, name: string): void {
  const file = findEnvironmentFile(rootDir, name);
  if (!file) throw new RoverError("X360_CONFIG", `Environment "${name}" was not found`);
  fs.unlinkSync(file);
}

export function setEnvironmentVariable(
  rootDir: string,
  envName: string,
  variable: EnvironmentVariable,
): EnvironmentFile {
  assertVariableName(variable.name);
  const env = readEnvironment(rootDir, envName);
  const entries = (env.entries || []).filter((entry) => entry.name !== variable.name);
  entries.push({
    name: variable.name,
    value: variable.secret ? undefined : variable.value ?? "",
    secret: Boolean(variable.secret),
    description: variable.description || "",
    enabled: variable.enabled !== false,
  });
  return writeEnvironment(rootDir, { ...env, entries });
}

export function unsetEnvironmentVariable(rootDir: string, envName: string, name: string): EnvironmentFile {
  const env = readEnvironment(rootDir, envName);
  const entries = (env.entries || []).filter((entry) => entry.name !== name);
  return writeEnvironment(rootDir, { ...env, entries });
}

export function compareEnvironments(rootDir: string): {
  environments: string[];
  rows: Array<{ name: string; secret: boolean; values: Record<string, string | null>; missing: string[] }>;
} {
  const environments = listEnvironments(rootDir);
  const names = new Set<string>();
  for (const env of environments) {
    for (const entry of env.entries || []) names.add(entry.name);
  }
  const rows = [...names].sort().map((name) => {
    const values: Record<string, string | null> = {};
    const missing: string[] = [];
    let secret = false;
    for (const env of environments) {
      const entry = (env.entries || []).find((item) => item.name === name && item.enabled !== false);
      if (!entry) {
        values[env.name] = null;
        missing.push(env.name);
        continue;
      }
      if (entry.secret) {
        secret = true;
        values[env.name] = "";
      } else {
        values[env.name] = entry.value ?? "";
      }
    }
    return { name, secret, values, missing };
  });
  return { environments: environments.map((env) => env.name), rows };
}

export function importDotenvIntoEnvironment(rootDir: string, envName: string, dotenvText: string): EnvironmentFile {
  const parsed = parseDotenv(dotenvText);
  const env = readEnvironment(rootDir, envName);
  const entries = [...(env.entries || [])];
  for (const [name, value] of Object.entries(parsed)) {
    assertVariableName(name);
    const index = entries.findIndex((entry) => entry.name === name);
    const next: EnvironmentVariable = { name, value, secret: false, description: "", enabled: true };
    if (index >= 0) entries[index] = { ...entries[index], ...next, secret: false };
    else entries.push(next);
  }
  return writeEnvironment(rootDir, { ...env, entries });
}

export function exportEnvironmentExample(env: EnvironmentFile): string {
  const lines = ["# Non-secret variables. Secret values stay in the editor secret store, the OS environment, or a gitignored .env file."];
  for (const entry of normalizeEnvironment(env).entries || []) {
    if (entry.enabled === false || entry.secret) continue;
    if (entry.description) lines.push(`# ${entry.description}`);
    lines.push(`${entry.name}=${entry.value ?? ""}`);
  }
  return `${lines.join("\n")}\n`;
}

export function parseBulkAssignments(text: string): EnvironmentVariable[] {
  const entries: EnvironmentVariable[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) throw new RoverError("X360_CONFIG", `Expected KEY=VALUE, got "${line}"`);
    const name = line.slice(0, eq).trim();
    assertVariableName(name);
    entries.push({ name, value: line.slice(eq + 1), secret: false, description: "", enabled: true });
  }
  return entries;
}

export function loadGlobals(rootDir: string): GlobalsFile {
  const file = path.join(rootDir, GLOBALS_FILE);
  if (!fs.existsSync(file)) return { kind: "globals", variables: {}, secrets: [], entries: [] };
  const data = readYamlFile<GlobalsFile>(file);
  const entries = entriesFrom(data);
  return { kind: "globals", ...splitEntries(entries), entries };
}

export function saveGlobals(rootDir: string, globals: GlobalsFile): GlobalsFile {
  const entries = entriesFrom(globals);
  for (const entry of entries) {
    assertVariableName(entry.name);
    if (entry.secret && entry.value) {
      throw new RoverError("X360_CONFIG", `Secret "${entry.name}" cannot be written to ${GLOBALS_FILE}`);
    }
  }
  const split = splitEntries(entries);
  const disk: GlobalsFile = {
    kind: "globals",
    variables: split.variables,
    secrets: split.secrets,
    entries: entries.map((entry) => ({
      name: entry.name,
      secret: Boolean(entry.secret),
      description: entry.description || "",
      enabled: entry.enabled !== false,
      ...(entry.secret ? {} : { value: entry.value ?? "" }),
    })),
  };
  writeYamlFile(path.join(rootDir, GLOBALS_FILE), disk);
  return { kind: "globals", ...split, entries };
}

export function publicEnvironmentView(env: EnvironmentFile): EnvironmentFile {
  const normalized = normalizeEnvironment(env);
  return {
    kind: "environment",
    name: normalized.name,
    variables: normalized.variables,
    secrets: normalized.secrets,
    entries: (normalized.entries || []).map((entry) => ({
      name: entry.name,
      secret: Boolean(entry.secret),
      description: entry.description || "",
      enabled: entry.enabled !== false,
      ...(entry.secret ? {} : { value: entry.value ?? "" }),
    })),
  };
}

function splitEntries(entries: EnvironmentVariable[]): { variables: Record<string, string>; secrets: string[] } {
  const variables: Record<string, string> = {};
  const secrets: string[] = [];
  for (const entry of entries) {
    if (entry.enabled === false) continue;
    if (entry.secret) secrets.push(entry.name);
    else variables[entry.name] = entry.value ?? "";
  }
  return { variables, secrets };
}

function findEnvironmentFile(rootDir: string, name: string): string | undefined {
  const direct = environmentFilePath(rootDir, name);
  if (fs.existsSync(direct)) return direct;
  const dir = path.join(rootDir, "environments");
  if (!fs.existsSync(dir)) return undefined;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".yaml") && !file.endsWith(".yml")) continue;
    const full = path.join(dir, file);
    const env = readYamlFile<EnvironmentFile>(full);
    if ((env.name || file.replace(/\.ya?ml$/, "")) === name) return full;
  }
  return undefined;
}

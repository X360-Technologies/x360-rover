import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type {
  CollectionFile,
  EnvironmentFile,
  FolderFile,
  LoadedCollection,
  LoadedFolder,
  LoadedRequest,
  RequestFile,
} from "../types.js";
import { writeFileAtomic } from "../security/atomic.js";
import { parseYamlSafe } from "../security/yaml-safe.js";
import { RoverError } from "../errors.js";

export const COLLECTION_FILE = "x360.collection.yaml";
export const FOLDER_FILE = "x360.folder.yaml";
export const REQUEST_EXT = ".x360.yaml";

export function parseYaml<T>(text: string, filePath = "input"): T {
  return parseYamlSafe<T>(text, filePath);
}

export function stringifyYaml(value: unknown): string {
  return YAML.stringify(value, {
    lineWidth: 100,
    defaultStringType: "PLAIN",
    defaultKeyType: "PLAIN",
  });
}

export function readYamlFile<T>(filePath: string): T {
  const text = fs.readFileSync(filePath, "utf8");
  return parseYaml<T>(text, filePath);
}

export function writeYamlFile(filePath: string, value: unknown): void {
  writeFileAtomic(filePath, stringifyYaml(value));
}

function isRequestFileName(name: string): boolean {
  return name.endsWith(REQUEST_EXT) && name !== COLLECTION_FILE && name !== FOLDER_FILE;
}

export function loadCollection(rootDir: string): LoadedCollection {
  const abs = path.resolve(rootDir);
  const collectionPath = path.join(abs, COLLECTION_FILE);
  if (!fs.existsSync(collectionPath)) {
    throw new RoverError("X360_CONFIG", `Not an X360 Rover collection: missing ${COLLECTION_FILE} in ${abs}. Create one with x360-rover init.`);
  }
  const collection = readYamlFile<CollectionFile>(collectionPath);
  if (collection.kind && collection.kind !== "collection") {
    throw new Error(`${collectionPath} is not a collection file`);
  }
  collection.kind = "collection";
  collection.version = 1;
  collection.name = collection.name || path.basename(abs);

  const folders: LoadedFolder[] = [];
  const requests: LoadedRequest[] = [];
  walk(abs, abs, folders, requests);

  requests.sort((a, b) => {
    const seq = (a.data.seq ?? 0) - (b.data.seq ?? 0);
    if (seq !== 0) return seq;
    return a.relativePath.localeCompare(b.relativePath);
  });

  const seen = new Map<string, string>();
  for (const req of requests) {
    if (!req.data.request?.method || !req.data.request?.url) {
      throw new Error(`Schema error in ${req.filePath}: request.method and request.url are required`);
    }
    const key = `${req.folderPath}::${req.data.name}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate request name "${req.data.name}" in ${req.filePath} and ${seen.get(key)}`);
    }
    seen.set(key, req.filePath);
  }

  const environments: EnvironmentFile[] = [];
  const envDir = path.join(abs, "environments");
  if (fs.existsSync(envDir)) {
    for (const name of fs.readdirSync(envDir).sort()) {
      if (!name.endsWith(".yaml") && !name.endsWith(".yml")) continue;
      const env = readYamlFile<EnvironmentFile>(path.join(envDir, name));
      env.kind = "environment";
      env.name = env.name || name.replace(/\.ya?ml$/, "");
      if (env.entries) {
        env.variables = {};
        env.secrets = [];
        for (const entry of env.entries) {
          if (entry.enabled === false) continue;
          if (entry.secret) env.secrets.push(entry.name);
          else env.variables[entry.name] = entry.value ?? "";
        }
      }
      environments.push(env);
    }
  }

  return { rootDir: abs, collection, folders, requests, environments };
}

function walk(
  root: string,
  dir: string,
  folders: LoadedFolder[],
  requests: LoadedRequest[],
): void {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.name === "environments" && dir === root) continue;
    if (entry.name === "node_modules" || entry.name === "reports") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const folderPath = path.join(full, FOLDER_FILE);
      const relativePath = path.relative(root, full).replaceAll("\\", "/");
      if (fs.existsSync(folderPath)) {
        const data = readYamlFile<FolderFile>(folderPath);
        data.kind = "folder";
        data.name = data.name || entry.name;
        folders.push({ dirPath: full, relativePath, data });
      } else {
        folders.push({
          dirPath: full,
          relativePath,
          data: { kind: "folder", name: entry.name },
        });
      }
      walk(root, full, folders, requests);
    } else if (entry.isFile() && isRequestFileName(entry.name)) {
      const data = readYamlFile<RequestFile>(full);
      data.kind = "request";
      data.name = data.name || entry.name.replace(REQUEST_EXT, "");
      data.request = data.request || { method: "GET", url: "" };
      const relativePath = path.relative(root, full).replaceAll("\\", "/");
      requests.push({
        filePath: full,
        relativePath,
        folderPath: path.relative(root, dir).replaceAll("\\", "/") || ".",
        line: requestLine(full),
        data,
      });
    }
  }
}

export function findCollections(startDir: string): string[] {
  const found: string[] = [];
  const abs = path.resolve(startDir);
  search(abs, found, 0);
  return found;
}

function search(dir: string, found: string[], depth: number): void {
  if (depth > 8) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  if (entries.some((e) => e.isFile() && e.name === COLLECTION_FILE)) {
    found.push(dir);
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
    search(path.join(dir, entry.name), found, depth + 1);
  }
}

export function saveRequest(filePath: string, data: RequestFile): void {
  const request = { ...data.request };
  if (request.tls && "passphrase" in request.tls) {
    const tls = { ...request.tls };
    delete tls.passphrase;
    request.tls = tls;
  }
  writeYamlFile(filePath, { ...data, request, kind: "request" });
}

export function saveCollection(rootDir: string, data: CollectionFile): void {
  writeYamlFile(path.join(rootDir, COLLECTION_FILE), { ...data, kind: "collection", version: 1 });
}

export function saveEnvironment(rootDir: string, data: EnvironmentFile): void {
  const file = path.join(rootDir, "environments", `${data.name}.yaml`);
  writeYamlFile(file, { ...data, kind: "environment" });
}

function requestLine(filePath: string): number {
  const text = fs.readFileSync(filePath, "utf8");
  const lines = text.split(/\r?\n/);
  const idx = lines.findIndex((line) => /^\s*url\s*:/.test(line) || /^\s*request\s*:/.test(line));
  return idx >= 0 ? idx + 1 : 1;
}

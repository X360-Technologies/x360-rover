import path from "node:path";
import { RoverError } from "../errors.js";

const BLOCKED_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export function safeJoin(root: string, ...parts: string[]): string {
  const base = path.resolve(root);
  const resolved = path.resolve(base, ...parts);
  const relative = path.relative(base, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new RoverError("X360_PATH", `Path traversal blocked: ${parts.join("/")} is outside the collection`);
  }
  return resolved;
}

export function assertInside(root: string, candidate: string): string {
  return safeJoin(root, path.relative(path.resolve(root), path.resolve(candidate)));
}

export function safeMerge<T extends Record<string, unknown>>(base: T, extra: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (BLOCKED_KEYS.has(key)) continue;
    out[key] = value;
  }
  return out as T;
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^\.+/, "");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new RoverError("X360_PATH", "File name is empty or unsafe");
  }
  return cleaned;
}

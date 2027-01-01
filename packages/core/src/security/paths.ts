import fs from "node:fs";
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

/** Resolve a workflow file reference inside the collection or workspace. Rejects absolute paths, `..`, and symlink escapes. */
export function confineFile(roots: string[], reference: string, label: string): string {
  const trimmed = reference.trim();
  if (!trimmed || path.isAbsolute(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
    throw new RoverError("X360_PATH", `${label} must be a relative path inside the collection or workspace`);
  }
  if (trimmed.split(/[\\/]/).includes("..")) {
    throw new RoverError("X360_PATH", `${label} cannot contain '..'`);
  }
  const base = path.resolve(roots[0] || ".");
  const resolved = path.resolve(base, trimmed);
  const real = realExisting(resolved);
  const allowed = roots.filter(Boolean).map((root) => realExisting(path.resolve(root)));
  const inside = allowed.some((root) => {
    const relative = path.relative(root, real);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
  if (!inside) {
    throw new RoverError("X360_PATH", `${label} resolves outside the collection or workspace`);
  }
  return real;
}

function realExisting(target: string): string {
  if (fs.existsSync(target)) return fs.realpathSync(target);
  const parent = path.dirname(target);
  if (parent !== target && fs.existsSync(parent)) return path.join(fs.realpathSync(parent), path.basename(target));
  return target;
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

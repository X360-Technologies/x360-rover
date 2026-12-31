import fs from "node:fs";
import path from "node:path";

export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function loadDotenvFiles(paths: string[]): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const file of paths) {
    if (!file || !fs.existsSync(file)) continue;
    Object.assign(merged, parseDotenv(fs.readFileSync(file, "utf8")));
  }
  return merged;
}

export function defaultDotenvPaths(collectionDir: string, cwd: string): string[] {
  return [
    path.join(cwd, ".env"),
    path.join(collectionDir, ".env"),
    path.join(collectionDir, ".env.local"),
  ];
}

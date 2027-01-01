import YAML from "yaml";
import { RoverError } from "../errors.js";

export const MAX_YAML_BYTES = 2 * 1024 * 1024;

export function parseYamlSafe<T>(text: string, filePath = "input"): T {
  if (Buffer.byteLength(text, "utf8") > MAX_YAML_BYTES) {
    throw new RoverError("X360_YAML_INVALID", `YAML in ${filePath} is larger than ${MAX_YAML_BYTES} bytes`, { filePath });
  }
  if (hasDisallowedYamlTag(text)) {
    throw new RoverError("X360_YAML_INVALID", `Custom YAML tags are not allowed in ${filePath}`, { filePath });
  }
  try {
    const doc = YAML.parseDocument(text, {
      schema: "core",
      prettyErrors: true,
      uniqueKeys: true,
    });
    if (doc.errors.length) {
      const first = doc.errors[0];
      const line = first.linePos?.[0]?.line;
      throw new RoverError("X360_YAML_INVALID", `Invalid YAML in ${filePath}${line ? `:${line}` : ""}: ${first.message}`, {
        filePath,
        line,
      });
    }
    const value = doc.toJS({ maxAliasCount: 50 }) as T;
    assertNoPollution(value, filePath);
    return value;
  } catch (err) {
    if (err instanceof RoverError) throw err;
    const line = (err as { linePos?: Array<{ line: number }> }).linePos?.[0]?.line;
    throw new RoverError(
      "X360_YAML_INVALID",
      `Invalid YAML in ${filePath}${line ? `:${line}` : ""}: ${err instanceof Error ? err.message : String(err)}`,
      { filePath, line },
    );
  }
}

function hasDisallowedYamlTag(text: string): boolean {
  if (text.includes("!!js/")) return true;
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf("!<", from);
    if (start < 0) return false;
    const before = text.slice(0, start).trimEnd();
    const lead = before.at(-1);
    if (lead && lead !== ":" && lead !== "-" && lead !== "[" && lead !== "," && lead !== "{") {
      from = start + 2;
      continue;
    }
    const end = text.indexOf(">", start + 2);
    if (end < 0) return false;
    const tag = text.slice(start + 2, end);
    if (tag.length > 0 && !tag.includes(" ") && !tag.includes("\t") && !tag.includes("\n") && !tag.includes("\r")) {
      return true;
    }
    from = start + 2;
  }
  return false;
}

function assertNoPollution(value: unknown, filePath: string): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) assertNoPollution(item, filePath);
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key === "__proto__" || key === "prototype" || key === "constructor") {
      throw new RoverError("X360_YAML_INVALID", `Unsafe YAML key "${key}" in ${filePath}`, { filePath });
    }
    assertNoPollution((value as Record<string, unknown>)[key], filePath);
  }
}

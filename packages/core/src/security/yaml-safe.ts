import YAML from "yaml";
import { RoverError } from "../errors.js";

export const MAX_YAML_BYTES = 2 * 1024 * 1024;

export function parseYamlSafe<T>(text: string, filePath = "input"): T {
  if (Buffer.byteLength(text, "utf8") > MAX_YAML_BYTES) {
    throw new RoverError("X360_YAML_INVALID", `YAML in ${filePath} is larger than ${MAX_YAML_BYTES} bytes`, { filePath });
  }
  if (/!!js\/|!<[^>\s]+>/.test(text)) {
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

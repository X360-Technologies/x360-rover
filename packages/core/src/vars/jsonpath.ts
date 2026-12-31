/** Minimal JSONPath: $.a.b[0].c and $[0].id */
export function getByJsonPath(data: unknown, pathExpr: string): unknown {
  if (!pathExpr || pathExpr === "$") return data;
  let expr = pathExpr.trim();
  if (expr.startsWith("$")) expr = expr.slice(1);
  const tokens: Array<string | number> = [];
  const re = /\.([A-Za-z_][\w]*)|\[(\d+)\]|\[['\"]([^'\"]+)['\"]\]/g;
  let match: RegExpExecArray | null;
  let consumed = 0;
  while ((match = re.exec(expr))) {
    if (match.index !== consumed) {
      throw new Error(`Unsupported JSONPath: ${pathExpr}`);
    }
    consumed = re.lastIndex;
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(Number(match[2]));
    else tokens.push(match[3]);
  }
  if (consumed !== expr.length) {
    throw new Error(`Unsupported JSONPath: ${pathExpr}`);
  }
  let current: unknown = data;
  for (const token of tokens) {
    if (current == null) return undefined;
    if (typeof token === "number") {
      if (!Array.isArray(current)) return undefined;
      current = current[token];
    } else {
      if (typeof current !== "object") return undefined;
      current = (current as Record<string, unknown>)[token];
    }
  }
  return current;
}

export function stringifyExtracted(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

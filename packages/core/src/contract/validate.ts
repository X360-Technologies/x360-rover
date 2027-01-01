export interface ContractIssue {
  level: "error" | "warning";
  message: string;
}

export interface ContractResult {
  ok: boolean;
  issues: ContractIssue[];
  operation?: string;
  status?: number;
}

type Schema = {
  $ref?: string;
  type?: string | string[];
  nullable?: boolean;
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  oneOf?: Schema[];
  anyOf?: Schema[];
  allOf?: Schema[];
  enum?: unknown[];
  format?: string;
  discriminator?: { propertyName: string; mapping?: Record<string, string> };
};

type OpenApiDoc = {
  paths?: Record<string, Record<string, OpenApiOperation>>;
  components?: { schemas?: Record<string, Schema> };
  definitions?: Record<string, Schema>;
};

type OpenApiOperation = {
  operationId?: string;
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { headers?: Record<string, unknown>; content?: Record<string, { schema?: Schema }> }>;
};

export function validateExchange(
  doc: OpenApiDoc,
  request: { method: string; url: string; headers?: Record<string, string>; body?: unknown },
  response: { status: number; headers: Record<string, string>; body?: unknown },
): ContractResult {
  const issues: ContractIssue[] = [];
  const matched = matchOperation(doc, request.method, request.url);
  if (!matched) {
    issues.push({ level: "warning", message: `Undocumented endpoint ${request.method} ${pathOf(request.url)}` });
    return { ok: false, issues };
  }
  const { operation, path } = matched;
  for (const param of operation.parameters || []) {
    if (param.required && param.in === "header" && !header(request.headers, param.name)) {
      issues.push({ level: "error", message: `Missing required header ${param.name}` });
    }
  }
  const requestSchema = operation.requestBody?.content?.["application/json"]?.schema;
  if (requestSchema && request.body !== undefined) issues.push(...validateSchema(request.body, requestSchema, doc, "request"));
  const responseSpec = operation.responses?.[String(response.status)] || operation.responses?.default;
  if (!responseSpec) {
    issues.push({ level: "error", message: `Status ${response.status} is not documented for ${request.method} ${path}` });
  } else {
    const contentType = header(response.headers, "content-type") || "";
    const media = responseSpec.content?.["application/json"];
    if (media && contentType && !contentType.includes("json")) {
      issues.push({ level: "error", message: `Expected a JSON content type, got ${contentType}` });
    }
    if (media?.schema) issues.push(...validateSchema(response.body, media.schema, doc, "$"));
    for (const name of Object.keys(responseSpec.headers || {})) {
      if (!header(response.headers, name)) issues.push({ level: "error", message: `Missing response header ${name}` });
    }
  }
  return {
    ok: issues.every((issue) => issue.level !== "error"),
    issues,
    operation: operation.operationId || `${request.method} ${path}`,
    status: response.status,
  };
}

export function coverageReport(
  doc: OpenApiDoc,
  exercised: Array<{ method: string; url: string; status: number }>,
): { operations: number; exercised: number; missing: string[] } {
  const missing: string[] = [];
  let operations = 0;
  for (const [path, methods] of Object.entries(doc.paths || {})) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!operation || typeof operation !== "object" || !("responses" in operation)) continue;
      for (const status of Object.keys(operation.responses || {})) {
        if (status === "default") continue;
        operations += 1;
        const hit = exercised.some((item) => item.method.toLowerCase() === method && matchPath(path, pathOf(item.url)) && String(item.status) === status);
        if (!hit) missing.push(`${method.toUpperCase()} ${path} ${status}`);
      }
    }
  }
  return { operations, exercised: operations - missing.length, missing };
}

function validateSchema(value: unknown, schema: Schema, doc: OpenApiDoc, at: string): ContractIssue[] {
  const resolved = resolve(schema, doc);
  const issues: ContractIssue[] = [];
  if (value == null) {
    if (resolved.nullable || (Array.isArray(resolved.type) && resolved.type.includes("null"))) return issues;
    if (resolved.type) issues.push({ level: "error", message: `${at} is null` });
    return issues;
  }
  if (resolved.allOf) for (const part of resolved.allOf) issues.push(...validateSchema(value, part, doc, at));
  if (resolved.anyOf) {
    const ok = resolved.anyOf.some((part) => validateSchema(value, part, doc, at).length === 0);
    if (!ok) issues.push({ level: "error", message: `${at} matches none of the anyOf schemas` });
  }
  if (resolved.oneOf) {
    const matches = resolved.oneOf.filter((part) => validateSchema(value, part, doc, at).length === 0).length;
    if (matches !== 1) issues.push({ level: "error", message: matches === 0 ? `${at} matches none of the oneOf schemas` : `${at} matches more than one oneOf schema` });
  }
  if (resolved.discriminator?.propertyName) {
    const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
    const tag = record?.[resolved.discriminator.propertyName];
    if (typeof tag !== "string") issues.push({ level: "error", message: `${at}.${resolved.discriminator.propertyName} is required for the discriminator` });
  }
  const type = Array.isArray(resolved.type) ? resolved.type.find((item) => item !== "null") : resolved.type;
  if (type === "object" || resolved.properties) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      issues.push({ level: "error", message: `${at} should be an object` });
      return issues;
    }
    const record = value as Record<string, unknown>;
    for (const name of resolved.required || []) {
      if (!(name in record)) issues.push({ level: "error", message: `${at}.${name} is required` });
    }
    for (const [name, child] of Object.entries(record)) {
      if (resolved.properties?.[name]) issues.push(...validateSchema(child, resolved.properties[name], doc, `${at}.${name}`));
      else if (resolved.additionalProperties === false) issues.push({ level: "warning", message: `${at}.${name} is not documented` });
    }
  } else if (type === "array") {
    if (!Array.isArray(value)) issues.push({ level: "error", message: `${at} should be an array` });
    else if (resolved.items) value.forEach((item, index) => issues.push(...validateSchema(item, resolved.items!, doc, `${at}[${index}]`)));
  } else if (type === "string" && typeof value !== "string") issues.push({ level: "error", message: `${at} should be a string` });
  else if ((type === "string" || (!type && resolved.format)) && typeof value === "string" && resolved.format && !matchesFormat(value, resolved.format)) {
    issues.push({ level: "error", message: `${at} is not a valid ${resolved.format}` });
  } else if ((type === "integer" || type === "number") && typeof value !== "number") issues.push({ level: "error", message: `${at} should be a number` });
  else if (type === "boolean" && typeof value !== "boolean") issues.push({ level: "error", message: `${at} should be a boolean` });
  if (resolved.enum && !resolved.enum.includes(value)) issues.push({ level: "error", message: `${at} is not an allowed value` });
  return issues;
}

function resolve(schema: Schema, doc: OpenApiDoc, seen = new Set<string>()): Schema {
  if (!schema.$ref) return schema;
  const extra = { ...schema };
  delete extra.$ref;
  if (seen.has(schema.$ref)) return extra;
  seen.add(schema.$ref);
  const name = schema.$ref.split("/").pop() || "";
  const target = doc.components?.schemas?.[name] || doc.definitions?.[name];
  if (!target) return schema;
  const resolved = resolve(target, doc, seen);
  return { ...resolved, ...extra };
}

function isEmail(value: string): boolean {
  if (!value || value.length > 320) return false;
  for (const ch of value) {
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") return false;
  }
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1;
}

function matchesFormat(value: string, format: string): boolean {
  if (format === "email") return isEmail(value);
  if (format === "uuid") return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  if (format === "uri" || format === "url") {
    try { new URL(value); return true; } catch { return false; }
  }
  if (format === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  if (format === "date-time") return !Number.isNaN(Date.parse(value)) && value.includes("T");
  if (format === "ipv4") return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split(".").every((part) => Number(part) <= 255);
  if (format === "ipv6") return value.includes(":") && /^[0-9a-f:]+$/i.test(value);
  return true;
}

function matchOperation(doc: OpenApiDoc, method: string, url: string): { path: string; operation: OpenApiOperation } | undefined {
  const path = pathOf(url);
  for (const [pattern, methods] of Object.entries(doc.paths || {})) {
    const operation = methods[method.toLowerCase()];
    if (operation && matchPath(pattern, path)) return { path: pattern, operation };
  }
  return undefined;
}

function matchPath(pattern: string, actual: string): boolean {
  const expected = pattern.split("/").filter(Boolean);
  const got = actual.split("/").filter(Boolean);
  if (expected.length !== got.length) return false;
  return expected.every((token, index) => token.startsWith("{") || token === got[index]);
}

function pathOf(url: string): string {
  try {
    return new URL(url, "http://contract.local").pathname;
  } catch {
    return url.split("?")[0] || "/";
  }
}

function header(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

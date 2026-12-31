import type { RequestFile } from "../types.js";

export function toCurl(request: RequestFile): string {
  const req = request.request;
  const parts = ["curl", "-X", req.method || "GET", shellQuote(req.url || "")];
  for (const h of req.headers || []) {
    if (h.enabled === false || !h.name) continue;
    parts.push("-H", shellQuote(`${h.name}: ${h.value || ""}`));
  }
  if (req.auth?.type === "bearer" && req.auth.token) {
    parts.push("-H", shellQuote(`Authorization: Bearer ${req.auth.token}`));
  }
  if (req.auth?.type === "basic") {
    parts.push("-u", shellQuote(`${req.auth.username || ""}:${req.auth.password || ""}`));
  }
  if (req.body?.type === "json" && req.body.json) {
    parts.push("-H", shellQuote("Content-Type: application/json"));
    parts.push("--data", shellQuote(req.body.json));
  } else if (req.body?.type === "raw" && req.body.raw) {
    parts.push("--data", shellQuote(req.body.raw));
  } else if (req.body?.type === "graphql" && req.body.graphql?.query) {
    parts.push("-H", shellQuote("Content-Type: application/json"));
    parts.push(
      "--data",
      shellQuote(JSON.stringify({ query: req.body.graphql.query, variables: safeJson(req.body.graphql.variables) })),
    );
  }
  return parts.join(" ");
}

function safeJson(text?: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

import type { HttpMethod, KeyValue, RequestFile } from "../types.js";

export function requestFromCurl(curl: string, name = "Imported curl"): RequestFile {
  const tokens = tokenize(curl.replace(/\\\r?\n/g, " "));
  if (!tokens.length || tokens[0] !== "curl") {
    throw new Error("Input does not look like a curl command");
  }
  let method: HttpMethod | undefined;
  let url = "";
  const headers: KeyValue[] = [];
  let body: string | undefined;
  let user: string | undefined;

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "-X" || t === "--request") {
      method = tokens[++i]?.toUpperCase() as HttpMethod;
    } else if (t === "-H" || t === "--header") {
      const header = tokens[++i] || "";
      const idx = header.indexOf(":");
      if (idx > 0) headers.push({ name: header.slice(0, idx).trim(), value: header.slice(idx + 1).trim(), enabled: true });
    } else if (t === "-d" || t === "--data" || t === "--data-raw" || t === "--data-binary") {
      body = tokens[++i];
      method = method || "POST";
    } else if (t === "-u" || t === "--user") {
      user = tokens[++i];
    } else if (t === "--url") {
      url = tokens[++i] || "";
    } else if (!t.startsWith("-") && !url) {
      url = t;
    }
  }

  if (!url) throw new Error("Could not find a URL in the curl command");
  const request: RequestFile = {
    kind: "request",
    name,
    request: {
      method: method || "GET",
      url,
      headers,
      auth: user
        ? { type: "basic", username: user.split(":")[0], password: user.split(":").slice(1).join(":") }
        : { type: "none" },
      body: body
        ? looksJson(body)
          ? { type: "json", json: body }
          : { type: "raw", raw: body }
        : { type: "none" },
    },
    tests: [{ name: "status is success", expression: "res.status >= 200 && res.status < 300" }],
  };
  return request;
}

function looksJson(text: string): boolean {
  const t = text.trim();
  return (t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"));
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) tokens.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

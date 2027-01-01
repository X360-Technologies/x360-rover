import { randomInt, randomUUID } from "node:crypto";
import type { HttpMethod, RequestFile } from "../types.js";

export interface HttpFileRequest {
  name: string;
  method: HttpMethod;
  url: string;
  headers: Array<{ name: string; value: string }>;
  body?: string;
  handler?: string;
}

export interface ParsedHttpFile {
  variables: Record<string, string>;
  requests: HttpFileRequest[];
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function isDeclarationChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 46 ||
    code === 45
  );
}

function parseDeclaration(line: string): { name: string; value: string } | undefined {
  const text = line.trim();
  if (!text.startsWith("@")) return undefined;
  const eq = text.indexOf("=");
  if (eq < 2) return undefined;
  const name = text.slice(1, eq).trim();
  if (!name || ![...name].every(isDeclarationChar)) return undefined;
  return { name, value: text.slice(eq + 1).trim() };
}

function parseRequestLine(line: string): { method: HttpMethod; url: string } | undefined {
  let index = 0;
  while (index < line.length && line[index] !== " " && line[index] !== "\t") index += 1;
  const method = line.slice(0, index).toUpperCase();
  if (!METHODS.has(method) || index === line.length) return undefined;
  while (index < line.length && (line[index] === " " || line[index] === "\t")) index += 1;
  let url = line.slice(index).trim();
  const split = url.lastIndexOf(" ");
  if (split > 0 && isHttpVersion(url.slice(split + 1))) url = url.slice(0, split).trimEnd();
  if (!url) return undefined;
  return { method: method as HttpMethod, url };
}

function isHttpVersion(token: string): boolean {
  if (!token.toUpperCase().startsWith("HTTP/")) return false;
  const version = token.slice(5);
  if (!version) return false;
  const parts = version.split(".");
  return parts.length <= 2 && parts.every((part) => part.length > 0 && [...part].every((ch) => ch >= "0" && ch <= "9"));
}

export function parseHttpFile(text: string): ParsedHttpFile {
  const variables: Record<string, string> = {};
  const requests: HttpFileRequest[] = [];
  const blocks = text.split(/^###.*$/m);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let i = 0;
    while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith("#") || lines[i].trim().startsWith("//"))) {
      const decl = parseDeclaration(lines[i]);
      if (decl) variables[decl.name] = decl.value;
      i += 1;
    }
    while (i < lines.length) {
      const decl = parseDeclaration(lines[i]);
      if (decl) {
        variables[decl.name] = decl.value;
        i += 1;
        continue;
      }
      break;
    }
    const start = lines[i]?.trim() || "";
    const parsedLine = parseRequestLine(start);
    if (!parsedLine) continue;
    const requestUrl = parsedLine.url;
    const nameLine = lines.slice(0, i).map((line) => line.trim()).find((line) => line.startsWith("# @name ") || line.startsWith("// @name "));
    const headers: Array<{ name: string; value: string }> = [];
    i += 1;
    while (i < lines.length && lines[i].trim() && !lines[i].startsWith(">") && !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i.test(lines[i])) {
      const idx = lines[i].indexOf(":");
      if (idx > 0) headers.push({ name: lines[i].slice(0, idx).trim(), value: lines[i].slice(idx + 1).trim() });
      i += 1;
    }
    if (lines[i]?.trim() === "") i += 1;
    const bodyLines: string[] = [];
    let handler = "";
    while (i < lines.length) {
      if (lines[i].trim().startsWith(">")) {
        handler = lines.slice(i).join("\n").replace(/^>\s*/, "").replace(/\{%|%\}/g, "").trim();
        break;
      }
      bodyLines.push(lines[i]);
      i += 1;
    }
    requests.push({
      name: nameLine ? nameLine.replace(/^.*@name\s+/, "") : `${parsedLine.method} ${requestUrl}`,
      method: parsedLine.method,
      url: requestUrl,
      headers,
      body: bodyLines.join("\n").trim() || undefined,
      handler: handler || undefined,
    });
  }
  return { variables, requests };
}

export function httpFileToRequests(parsed: ParsedHttpFile): RequestFile[] {
  return parsed.requests.map((item, index) => ({
    kind: "request",
    name: item.name,
    seq: index + 1,
    request: {
      method: item.method,
      url: item.url,
      headers: item.headers.map((header) => ({ ...header, enabled: true })),
      auth: { type: "inherit" },
      body: item.body ? { type: item.body.trim().startsWith("{") ? "json" : "raw", json: item.body, raw: item.body } : { type: "none" },
    },
    scripts: item.handler ? { post: item.handler } : undefined,
  }));
}

export function requestsToHttpFile(requests: RequestFile[], variables: Record<string, string> = {}): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(variables)) lines.push(`@${name} = ${value}`);
  if (lines.length) lines.push("");
  for (const request of requests) {
    lines.push(`### ${request.name}`);
    lines.push(`# @name ${request.name.replace(/\s+/g, "")}`);
    lines.push(`${request.request.method} ${request.request.url}`);
    for (const header of request.request.headers || []) lines.push(`${header.name}: ${header.value}`);
    const body = request.request.body?.json || request.request.body?.raw;
    if (body) {
      lines.push("");
      lines.push(body);
    }
    if (request.scripts?.post) {
      lines.push("");
      lines.push(`> {%`);
      lines.push(request.scripts.post);
      lines.push(`%}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function dynamicHttpValue(name: string, dotenv: Record<string, string>, processEnv: NodeJS.ProcessEnv): string | undefined {
  if (name === "$guid" || name === "$randomUUID") return randomUUID();
  if (name === "$timestamp") return String(Math.floor(Date.now() / 1000));
  if (name.startsWith("$randomInt")) {
    const match = name.match(/\$randomInt\s+(\d+)\s+(\d+)/);
    const min = match ? Number(match[1]) : 0;
    const max = match ? Number(match[2]) : 1000;
    const low = Math.min(min, max);
    const high = Math.max(min, max);
    return String(randomInt(low, high + 1));
  }
  if (name.startsWith("$dotenv ")) return dotenv[name.slice(8).trim()];
  if (name.startsWith("$processEnv ")) return processEnv[name.slice(12).trim()];
  return undefined;
}

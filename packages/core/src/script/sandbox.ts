import vm from "node:vm";
import type { AssertionResult, HttpResponseData, RequestConfig } from "../types.js";
import { expect } from "../assert/expect.js";

export interface ScriptRuntime {
  req: {
    getUrl: () => string;
    setUrl: (url: string) => void;
    getMethod: () => string;
    setMethod: (method: string) => void;
    getHeader: (name: string) => string | undefined;
    setHeader: (name: string, value: string) => void;
    getBody: () => unknown;
    setBody: (body: unknown) => void;
  };
  res?: {
    getStatus: () => number;
    getStatusText: () => string;
    getHeader: (name: string) => string | undefined;
    getHeaders: () => Record<string, string>;
    getBody: () => unknown;
    getResponseTime: () => number;
    status: number;
    body: unknown;
    headers: Record<string, string>;
    timeMs: number;
  };
  vars: Record<string, string>;
  logs: string[];
  tests: AssertionResult[];
}

export function createRequestFacade(request: RequestConfig): ScriptRuntime["req"] {
  return {
    getUrl: () => request.url,
    setUrl: (url: string) => {
      request.url = url;
    },
    getMethod: () => request.method,
    setMethod: (method: string) => {
      request.method = method as RequestConfig["method"];
    },
    getHeader: (name: string) => {
      const found = (request.headers || []).find(
        (h) => h.name.toLowerCase() === name.toLowerCase(),
      );
      return found?.value;
    },
    setHeader: (name: string, value: string) => {
      request.headers = request.headers || [];
      const found = request.headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
      if (found) found.value = value;
      else request.headers.push({ name, value, enabled: true });
    },
    getBody: () => request.body,
    setBody: (body: unknown) => {
      request.body = request.body || { type: "json" };
      if (typeof body === "string") {
        request.body.type = "raw";
        request.body.raw = body;
      } else {
        request.body.type = "json";
        request.body.json = JSON.stringify(body, null, 2);
      }
    },
  };
}

export function createResponseFacade(response: HttpResponseData): NonNullable<ScriptRuntime["res"]> {
  const body = response.bodyJson !== undefined ? response.bodyJson : response.bodyText;
  return {
    getStatus: () => response.status,
    getStatusText: () => response.statusText,
    getHeader: (name: string) => response.headers[name.toLowerCase()] ?? response.headers[name],
    getHeaders: () => response.headers,
    getBody: () => body,
    getResponseTime: () => response.timeMs,
    status: response.status,
    body,
    headers: response.headers,
    timeMs: response.timeMs,
  };
}

export function runScript(
  code: string,
  runtime: ScriptRuntime,
  timeoutMs = 5000,
): void {
  if (!code || !code.trim()) return;

  const x360 = {
    setVar: (name: string, value: unknown) => {
      runtime.vars[name] = value == null ? "" : String(value);
    },
    getVar: (name: string) => runtime.vars[name],
    setEnvVar: (name: string, value: unknown) => {
      runtime.vars[name] = value == null ? "" : String(value);
    },
    getEnvVar: (name: string) => runtime.vars[name],
    interpolate: (value: string) => value,
  };

  const sandbox: Record<string, unknown> = {
    console: {
      log: (...args: unknown[]) => runtime.logs.push(args.map(String).join(" ")),
      warn: (...args: unknown[]) => runtime.logs.push(args.map(String).join(" ")),
      error: (...args: unknown[]) => runtime.logs.push(args.map(String).join(" ")),
    },
    req: runtime.req,
    res: runtime.res,
    request: runtime.req,
    response: runtime.res,
    x360,
    bru: x360,
    vars: runtime.vars,
    expect,
    test: (name: string, fn: () => void) => {
      try {
        fn();
        runtime.tests.push({ name, passed: true });
      } catch (err) {
        runtime.tests.push({
          name,
          passed: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    JSON,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    parseInt,
    parseFloat,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
  };

  const context = vm.createContext(sandbox, { name: "x360-script" });
  try {
    vm.runInContext(code, context, { timeout: timeoutMs, displayErrors: true });
  } catch (err) {
    throw new Error(`Script error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

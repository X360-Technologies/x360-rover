import { getQuickJS, newAsyncContext, shouldInterruptAfterDeadline, type QuickJSAsyncContext, type QuickJSContext, type QuickJSHandle } from "quickjs-emscripten";
import type { AssertionResult, HttpResponseData, RequestConfig } from "../types.js";
import { RoverError } from "../errors.js";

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
    grpc?: import("../types.js").GrpcResponseStatus;
  };
  vars: Record<string, string>;
  logs: string[];
  tests: AssertionResult[];
  sendRequest?: (request: { url: string; method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
    status: number;
    headers: Record<string, string>;
    body: string;
  }>;
}

export interface ScriptOptions {
  timeoutMs?: number;
  memoryLimitBytes?: number;
  allowNetwork?: boolean;
  allowFs?: boolean;
}

let quickJsPromise: ReturnType<typeof getQuickJS> | undefined;

function loadQuickJS() {
  quickJsPromise ??= getQuickJS();
  return quickJsPromise;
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
      const found = (request.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase());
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
    grpc: response.grpc,
  };
}

export async function runScript(code: string, runtime: ScriptRuntime, timeoutOrOptions: number | ScriptOptions = 5000): Promise<void> {
  if (!code || !code.trim()) return;
  const options = typeof timeoutOrOptions === "number" ? { timeoutMs: timeoutOrOptions } : timeoutOrOptions;
  if (options.allowFs || options.allowNetwork) {
    throw new RoverError("X360_SCRIPT", "Script error: filesystem and network access stay disabled unless a future explicit host grant is added");
  }
  const timeoutMs = options.timeoutMs ?? 5000;
  const useBridge = Boolean(runtime.sendRequest);
  const QuickJS = useBridge ? undefined : await loadQuickJS();
  const vm: QuickJSContext | QuickJSAsyncContext = useBridge ? await newAsyncContext() : QuickJS!.newContext();
  const handles: QuickJSHandle[] = [];
  let sendCount = 0;
  try {
    vm.runtime.setMemoryLimit(options.memoryLimitBytes ?? 8 * 1024 * 1024);
    vm.runtime.setMaxStackSize(512 * 1024);
    vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeoutMs));
    bindHost(vm, runtime, handles);
    if (useBridge) {
      const asyncVm = vm as QuickJSAsyncContext;
      const send = asyncVm.newAsyncifiedFunction("__sendRequest", async (handle) => {
        sendCount += 1;
        if (sendCount > 10) throw new Error("pm.sendRequest limit reached");
        const spec = JSON.parse(String(asyncVm.dump(handle))) as { url: string; method?: string; headers?: Record<string, string>; body?: string };
        runtime.logs.push(`pm.sendRequest ${spec.method || "GET"} ${spec.url}`);
        const response = await runtime.sendRequest!(spec);
        return asyncVm.newString(JSON.stringify(response));
      });
      asyncVm.setProp(asyncVm.global, "__sendRequest", send);
      handles.push(send);
    }
    const prelude = useBridge ? await (vm as QuickJSAsyncContext).evalCodeAsync(PRELUDE) : vm.evalCode(PRELUDE);
    if (prelude.error) {
      const dumped = vm.dump(prelude.error);
      prelude.error.dispose();
      throw new RoverError("X360_SCRIPT", `Script error: ${formatDump(dumped)}`);
    }
    prelude.value.dispose();
    const result = useBridge ? await (vm as QuickJSAsyncContext).evalCodeAsync(code, "x360-script.js") : vm.evalCode(code, "x360-script.js");
    if (result.error) {
      const dumped = vm.dump(result.error);
      result.error.dispose();
      const message = formatDump(dumped);
      if (message.includes("interrupted")) {
        throw new RoverError("X360_SCRIPT", `Script error: timed out after ${timeoutMs}ms`);
      }
      throw new RoverError("X360_SCRIPT", `Script error: ${message}`);
    }
    result.value.dispose();
  } catch (err) {
    if (err instanceof RoverError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("interrupted") || message.includes("memory")) {
      throw new RoverError("X360_SCRIPT", `Script error: ${message.includes("interrupted") ? `timed out after ${timeoutMs}ms` : message}`);
    }
    throw new RoverError("X360_SCRIPT", `Script error: ${message}`);
  } finally {
    for (const handle of handles) handle.dispose();
    vm.dispose();
  }
}

export async function evaluateExpression(expression: string, runtime: ScriptRuntime, timeoutMs = 2000): Promise<void> {
  const wrapped = `if (!(${expression})) { throw new Error(${JSON.stringify(`Expression returned false: ${expression}`)}); }`;
  await runScript(wrapped, runtime, timeoutMs);
}

function bindHost(vm: QuickJSContext, runtime: ScriptRuntime, handles: QuickJSHandle[]): void {
  const expose = (name: string, fn: (...args: QuickJSHandle[]) => QuickJSHandle | void) => {
    const handle = vm.newFunction(name, fn);
    vm.setProp(vm.global, name, handle);
    handles.push(handle);
  };
  const str = (handle: QuickJSHandle | undefined) => (handle ? String(vm.dump(handle)) : "");
  expose("__log", (...args) => {
    runtime.logs.push(args.map((arg) => str(arg)).join(" "));
  });
  expose("__getVar", (name) => vm.newString(runtime.vars[str(name)] ?? ""));
  expose("__setVar", (name, value) => {
    runtime.vars[str(name)] = str(value);
  });
  expose("__reqGetUrl", () => vm.newString(runtime.req.getUrl()));
  expose("__reqSetUrl", (url) => {
    runtime.req.setUrl(str(url));
  });
  expose("__reqGetMethod", () => vm.newString(runtime.req.getMethod()));
  expose("__reqSetMethod", (method) => {
    runtime.req.setMethod(str(method));
  });
  expose("__reqGetHeader", (name) => vm.newString(runtime.req.getHeader(str(name)) ?? ""));
  expose("__reqSetHeader", (name, value) => {
    runtime.req.setHeader(str(name), str(value));
  });
  expose("__reqGetBody", () => vm.newString(JSON.stringify(runtime.req.getBody() ?? null)));
  expose("__reqSetBody", (body) => {
    const text = str(body);
    try {
      runtime.req.setBody(JSON.parse(text));
    } catch {
      runtime.req.setBody(text);
    }
  });
  expose("__resJson", () =>
    vm.newString(
      JSON.stringify(
        runtime.res
          ? {
              status: runtime.res.status,
              statusText: runtime.res.getStatusText(),
              headers: runtime.res.headers,
              body: runtime.res.body,
              bodyText: typeof runtime.res.body === "string" ? runtime.res.body : JSON.stringify(runtime.res.body ?? ""),
              timeMs: runtime.res.timeMs,
              grpc: runtime.res.grpc,
            }
          : null,
      ),
    ),
  );
  expose("__testResult", (name, passed, error) => {
    runtime.tests.push({
      name: str(name),
      passed: str(passed) === "true",
      error: str(error) || undefined,
    });
  });
}

function formatDump(value: unknown): string {
  if (value && typeof value === "object" && "message" in value) {
    return String((value as { message: unknown }).message);
  }
  return String(value);
}

const PRELUDE = `
const console = {
  log: (...args) => __log(args.map(String).join(" ")),
  warn: (...args) => __log(args.map(String).join(" ")),
  error: (...args) => __log(args.map(String).join(" ")),
};
const req = {
  getUrl: () => __reqGetUrl(),
  setUrl: (url) => __reqSetUrl(String(url)),
  getMethod: () => __reqGetMethod(),
  setMethod: (method) => __reqSetMethod(String(method)),
  getHeader: (name) => { const v = __reqGetHeader(String(name)); return v === "" ? undefined : v; },
  setHeader: (name, value) => __reqSetHeader(String(name), String(value)),
  getBody: () => JSON.parse(__reqGetBody()),
  setBody: (body) => __reqSetBody(typeof body === "string" ? body : JSON.stringify(body)),
};
const __res = JSON.parse(__resJson());
const res = __res ? {
  status: __res.status,
  body: __res.body,
  bodyText: __res.bodyText,
  headers: __res.headers,
  timeMs: __res.timeMs,
  grpc: __res.grpc,
  getStatus: () => __res.status,
  getStatusText: () => __res.statusText,
  getHeader: (name) => __res.headers[String(name).toLowerCase()] ?? __res.headers[name],
  getHeaders: () => __res.headers,
  getBody: () => { if (typeof __res.body === "string") { try { return JSON.parse(__res.body); } catch { return __res.body; } } return __res.body; },
  getResponseTime: () => __res.timeMs,
} : undefined;
const vars = new Proxy({}, {
  get: (_t, key) => __getVar(String(key)),
  set: (_t, key, value) => { __setVar(String(key), encodeVar(value)); return true; },
});
const x360 = {
  setVar: (name, value) => __setVar(String(name), encodeVar(value)),
  getVar: (name) => decodeVar(__getVar(String(name))),
  setEnvVar: (name, value) => __setVar(String(name), encodeVar(value)),
  getEnvVar: (name) => __getVar(String(name)),
  interpolate: (value) => String(value),
};
const grpc = __res && __res.grpc ? __res.grpc : undefined;
globalThis.response = res;
function grpcStatusMatches(expected) {
  if (!grpc) return false;
  if (typeof expected === "number") return grpc.code === expected || res.status === expected;
  const text = String(expected);
  if (/^\\d+$/.test(text)) return grpc.code === Number(text) || res.status === Number(text);
  return grpc.status === text.toUpperCase();
}
const bru = {
  setNextRequest: (name) => x360.setVar("$nextRequest", name == null ? "" : String(name)),
  setVar: (name, value) => x360.setVar(name, value),
  getVar: (name) => x360.getVar(name),
  setEnvVar: (name, value) => x360.setEnvVar(name, value),
  getEnvVar: (name) => x360.getEnvVar(name),
  interpolate: (value) => String(value),
};
function variableBag() {
  return {
    get: (name) => x360.getVar(name),
    set: (name, value) => x360.setVar(name, value),
    unset: (name) => x360.setVar(name, ""),
    has: (name) => x360.getVar(name) !== "",
  };
}
const pm = {
  execution: {
    setNextRequest: (name) => x360.setVar("$nextRequest", name == null ? "" : String(name)),
  },
  environment: variableBag(),
  collectionVariables: variableBag(),
  variables: variableBag(),
  globals: variableBag(),
  iterationData: variableBag(),
  request: req,
  response: {
    json: () => (res ? res.body : undefined),
    text: () => (res ? res.bodyText : ""),
    get code() { return res ? res.status : 0; },
    get status() { return res && res.grpc ? res.grpc.status : (res ? res.statusText : ""); },
    get grpc() { return res ? res.grpc : undefined; },
    to: {
      have: {
        status(expected) {
          if (res && res.grpc && grpcStatusMatches(expected)) return;
          const actual = res ? res.status : undefined;
          if (actual !== expected && String(actual) !== String(expected)) {
            throw new Error("expected status " + format(res && res.grpc ? res.grpc.status : actual) + " to equal " + format(expected));
          }
        },
      },
    },
    headers: { get: (name) => (res ? res.getHeader(name) : undefined) },
    get responseTime() { return res ? res.timeMs : 0; },
  },
  test: (name, fn) => test(name, fn),
  expect: (actual) => expect(actual),
  sendRequest: (input, callback) => {
    if (typeof __sendRequest !== "function") {
      console.warn("pm.sendRequest is not available: scripts cannot open the network.");
      if (typeof callback === "function") callback(new Error("pm.sendRequest is unavailable"));
      return undefined;
    }
    const spec = typeof input === "string" ? { url: input, method: "GET" } : {
      url: input.url,
      method: input.method || "GET",
      headers: input.header || input.headers || {},
      body: typeof input.body === "string" ? input.body : (input.body && input.body.raw) || "",
    };
    const raw = JSON.parse(__sendRequest(JSON.stringify(spec)));
    const response = {
      code: raw.status,
      status: raw.status,
      headers: raw.headers,
      text: () => raw.body,
      json: () => JSON.parse(raw.body || "null"),
    };
    if (typeof callback === "function") callback(null, response);
    return response;
  },
  info: { eventName: res ? "test" : "prerequest", requestName: "", iteration: 0, iterationCount: 1 },
  cookies: { get: () => undefined, has: () => false },
};
const postman = {
  setNextRequest: (name) => x360.setVar("$nextRequest", name == null ? "" : String(name)),
};
const client = {
  test: (name, fn) => test(name, fn),
  assert: (condition, message) => { if (!condition) throw new Error(message || "assertion failed"); },
  global: variableBag(),
};
function encodeVar(value) {
  if (value == null) return value === null ? "null" : "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
function decodeVar(value) {
  if (typeof value !== "string") return value;
  if (value === "null") return null;
  if (value.startsWith("{") || value.startsWith("[")) { try { return JSON.parse(value); } catch { return value; } }
  return value;
}
function unsupported(name) { console.warn(name + " is not supported in X360 Rover scripts."); }
function format(value) { try { return JSON.stringify(value); } catch { return String(value); } }
function expect(actual) {
  return {
    to: {
      equal(expected) { if (actual !== expected) throw new Error("expected " + format(actual) + " to equal " + format(expected)); },
      eql(expected) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("expected " + format(actual) + " to deeply equal " + format(expected)); },
      include(expected) {
        if (typeof actual === "string" && actual.includes(String(expected))) return;
        if (Array.isArray(actual) && actual.includes(expected)) return;
        throw new Error("expected " + format(actual) + " to include " + format(expected));
      },
      be: {
        get ok() { if (!actual) throw new Error("expected " + format(actual) + " to be ok"); return true; },
        a(type) {
          const actualType = Array.isArray(actual) ? "array" : typeof actual;
          if (actualType !== type) throw new Error("expected " + format(actual) + " to be a " + type);
        },
        equal(expected) { if (actual !== expected) throw new Error("expected " + format(actual) + " to equal " + format(expected)); },
        eql(expected) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("expected " + format(actual) + " to deeply equal " + format(expected)); },
      },
    },
    have: {
      property(name, value) {
        if (actual == null || typeof actual !== "object" || !(name in actual)) throw new Error("expected object to have property " + name);
        if (arguments.length > 1 && actual[name] !== value) throw new Error("expected property " + name + " to equal " + format(value));
      },
      status(code) {
        if (actual && typeof actual === "object" && actual.grpc && grpcStatusMatches(code)) return;
        const status = actual && typeof actual === "object" && "status" in actual ? actual.status : actual;
        if (status !== code && String(status) !== String(code)) throw new Error("expected status " + format(status) + " to equal " + format(code));
      },
    },
  };
}
function test(name, fn) {
  try { fn(); __testResult(String(name), "true", ""); }
  catch (err) { __testResult(String(name), "false", err && err.message ? err.message : String(err)); }
}
`;

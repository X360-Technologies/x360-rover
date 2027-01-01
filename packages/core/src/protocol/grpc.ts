import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import fs from "node:fs";
import type { HttpResponseData, RequestConfig, TlsOptions } from "../types.js";
import { RoverError } from "../errors.js";
import { safeJoin } from "../security/paths.js";
import { protocolResponse } from "./session.js";

export type GrpcStreaming = "unary" | "server" | "client" | "bidi";

export interface GrpcMethodInfo {
  name: string;
  streaming: GrpcStreaming;
  template: string;
}

export interface GrpcServiceInfo {
  name: string;
  methods: GrpcMethodInfo[];
}

export async function runGrpc(
  request: RequestConfig,
  url: string,
  collectionDir: string,
  started: number,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
  tls?: TlsOptions,
): Promise<HttpResponseData> {
  const grpcConfig = request.grpc;
  if (!grpcConfig?.service || !grpcConfig.method) {
    throw new RoverError("X360_CONFIG", "gRPC requests need grpc.service and grpc.method");
  }
  const target = grpcTarget(url).replace(/^\/\//, "");
  const secure = /^grpcs:\/\//i.test(url) || /^https:\/\//i.test(url);
  const client = await createClient(grpcConfig, collectionDir, target, secure, tls || request.tls);
  const payloads = readPayloads(grpcConfig);
  const streaming = grpcConfig.streaming || "unary";
  const deadlineMs = timeoutMs || request.timeoutMs;

  try {
    if (streaming === "server") {
      const messages = await callServerStream(client, grpcConfig.method, payloads[0] ?? {}, signal, headers, deadlineMs);
      return protocolResponse(200, { messages }, started, url);
    }
    if (streaming === "client") {
      const message = await callClientStream(client, grpcConfig.method, payloads, signal, headers, deadlineMs);
      return protocolResponse(200, message, started, url);
    }
    if (streaming === "bidi") {
      const messages = await callBidi(client, grpcConfig.method, payloads, signal, headers, deadlineMs);
      return protocolResponse(200, { messages }, started, url);
    }
    const message = await callUnary(client, grpcConfig.method, payloads[0] ?? {}, signal, headers, deadlineMs);
    return protocolResponse(200, message, started, url);
  } finally {
    client.close();
  }
}

export async function inspectGrpc(options: {
  protoPath?: string;
  collectionDir: string;
  target?: string;
  useReflection?: boolean;
}): Promise<GrpcServiceInfo[]> {
  const root = options.protoPath
    ? await loadProtoRoot(resolveProto(options.collectionDir, options.protoPath))
    : await loadReflectionRoot(options.target || "");
  return listServices(root);
}

function grpcTarget(url: string): string {
  return url.replace(/^grpcs?:\/\//i, "").replace(/^https?:\/\//i, "");
}

function resolveProto(collectionDir: string, protoPath: string): string {
  return path.isAbsolute(protoPath) ? protoPath : safeJoin(collectionDir, protoPath);
}

function readPayloads(config: NonNullable<RequestConfig["grpc"]>): unknown[] {
  if (config.messages?.length) return config.messages.map((item, index) => parseJson(item, `messages[${index}]`));
  if (!config.message) return [{}];
  const parsed = parseJson(config.message, "message");
  return Array.isArray(parsed) ? parsed : [parsed];
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new RoverError("X360_CONFIG", `gRPC ${label} is not valid JSON`);
  }
}

async function createClient(
  config: NonNullable<RequestConfig["grpc"]>,
  collectionDir: string,
  target: string,
  secure = false,
  tls?: TlsOptions,
): Promise<grpc.Client & Record<string, Function>> {
  if (!config.protoPath && !config.useReflection) {
    throw new RoverError("X360_CONFIG", "gRPC needs grpc.protoPath or grpc.useReflection");
  }
  const options = {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  };
  let loaded: Record<string, unknown>;
  if (config.protoPath) {
    const definition = await protoLoader.load(resolveProto(collectionDir, config.protoPath), options);
    loaded = grpc.loadPackageDefinition(definition) as Record<string, unknown>;
  } else {
    const { GrpcReflection } = await import("grpc-js-reflection-client");
    const reflection = new GrpcReflection(target, channelCredentials(secure, tls));
    const descriptor = await reflection.getDescriptorBySymbol(config.service);
    loaded = descriptor.getPackageObject(options) as Record<string, unknown>;
  }
  const Service = findService(loaded, config.service);
  if (!Service) throw new RoverError("X360_CONFIG", `gRPC service ${config.service} was not found`);
  return new Service(target, channelCredentials(secure, tls)) as grpc.Client & Record<string, Function>;
}

function channelCredentials(secure: boolean, tls?: TlsOptions): grpc.ChannelCredentials {
  if (!secure || tls?.insecure) return grpc.credentials.createInsecure();
  const root = tls?.caFile ? fs.readFileSync(tls.caFile) : null;
  const key = tls?.keyFile ? fs.readFileSync(tls.keyFile) : null;
  const cert = tls?.certFile ? fs.readFileSync(tls.certFile) : null;
  return grpc.credentials.createSsl(root, key, cert);
}

function findService(loaded: Record<string, unknown>, name: string): grpc.ServiceClientConstructor | undefined {
  const parts = name.split(".");
  let current: unknown = loaded;
  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "function" ? (current as grpc.ServiceClientConstructor) : undefined;
}

function callUnary(
  client: Record<string, Function>,
  method: string,
  payload: unknown,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const call = invoke(client, method);
    const rpc = call(payload, metadataOf(headers), callOptions(timeoutMs), (err: grpc.ServiceError | null, response: unknown) => {
      if (err) reject(new RoverError("X360_NETWORK", `gRPC ${method} failed: ${err.message}`));
      else resolve(response);
    });
    signal?.addEventListener("abort", () => rpc?.cancel?.(), { once: true });
  });
}

function callServerStream(
  client: Record<string, Function>,
  method: string,
  payload: unknown,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const stream = invoke(client, method)(payload, metadataOf(headers), callOptions(timeoutMs)) as grpc.ClientReadableStream<unknown>;
    const messages: unknown[] = [];
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    stream.on("data", (message) => messages.push(message));
    stream.on("error", (err) => reject(new RoverError("X360_NETWORK", `gRPC stream failed: ${err.message}`)));
    stream.on("end", () => resolve(messages));
  });
}

function callClientStream(
  client: Record<string, Function>,
  method: string,
  payloads: unknown[],
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const stream = invoke(client, method)(metadataOf(headers), callOptions(timeoutMs), (err: grpc.ServiceError | null, response: unknown) => {
      if (err) reject(new RoverError("X360_NETWORK", `gRPC ${method} failed: ${err.message}`));
      else resolve(response);
    }) as grpc.ClientWritableStream<unknown>;
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    for (const payload of payloads) stream.write(payload);
    stream.end();
  });
}

function callBidi(
  client: Record<string, Function>,
  method: string,
  payloads: unknown[],
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const stream = invoke(client, method)(metadataOf(headers), callOptions(timeoutMs)) as grpc.ClientDuplexStream<unknown, unknown>;
    const messages: unknown[] = [];
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    stream.on("data", (message) => messages.push(message));
    stream.on("error", (err) => reject(new RoverError("X360_NETWORK", `gRPC stream failed: ${err.message}`)));
    stream.on("end", () => resolve(messages));
    for (const payload of payloads) stream.write(payload);
    stream.end();
  });
}

function callOptions(timeoutMs?: number): grpc.CallOptions {
  return timeoutMs ? { deadline: new Date(Date.now() + timeoutMs) } : {};
}

function metadataOf(headers: Record<string, string>): grpc.Metadata {
  const metadata = new grpc.Metadata();
  for (const [key, value] of Object.entries(headers)) metadata.set(key, value);
  return metadata;
}

function invoke(client: Record<string, Function>, method: string): Function {
  if (typeof client[method] !== "function") {
    throw new RoverError("X360_CONFIG", `gRPC method ${method} was not found`);
  }
  return client[method].bind(client);
}

async function loadProtoRoot(protoPath: string): Promise<protobufRoot> {
  const protobuf = await import("protobufjs");
  const root = await protobuf.load(protoPath);
  root.resolveAll();
  return root;
}

async function loadReflectionRoot(target: string): Promise<protobufRoot> {
  if (!target) throw new RoverError("X360_CONFIG", "gRPC reflection needs a server address");
  const { GrpcReflection } = await import("grpc-js-reflection-client");
  const reflection = new GrpcReflection(grpcTarget(target), grpc.credentials.createInsecure());
  const services = await reflection.listServices();
  const roots: protobufRoot[] = [];
  for (const service of services) {
    if (service.startsWith("grpc.")) continue;
    const descriptor = await reflection.getDescriptorBySymbol(service);
    roots.push(descriptor.getProtobufJsRoot() as protobufRoot);
  }
  return mergeRoots(roots);
}

interface protobufRoot {
  nested?: Record<string, unknown>;
  lookupService?(name: string): unknown;
}

function mergeRoots(roots: protobufRoot[]): protobufRoot {
  const nested: Record<string, unknown> = {};
  for (const root of roots) Object.assign(nested, root.nested || {});
  return {
    nested,
    lookupService(name: string) {
      for (const root of roots) {
        try {
          return root.lookupService?.(name);
        } catch {
          // try the next descriptor
        }
      }
      return undefined;
    },
  };
}

function listServices(root: protobufRoot): GrpcServiceInfo[] {
  const services: GrpcServiceInfo[] = [];
  walk(root.nested || {}, "", (name, value) => {
    if (!isService(value)) return;
    const methods = Object.entries(value.methods || {}).map(([methodName, method]) => ({
      name: methodName,
      streaming: streamingOf(method),
      template: JSON.stringify(templateOf(method.resolvedRequestType), null, 2),
    }));
    services.push({ name, methods });
  });
  return services;
}

function walk(nested: Record<string, unknown>, prefix: string, visit: (name: string, value: ServiceLike) => void): void {
  for (const [key, value] of Object.entries(nested)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isService(value)) visit(name, value);
    else if (value && typeof value === "object" && "nested" in value) {
      walk((value as { nested?: Record<string, unknown> }).nested || {}, name, visit);
    }
  }
}

interface ServiceLike {
  methods?: Record<string, MethodLike>;
}

interface MethodLike {
  requestStream?: boolean;
  responseStream?: boolean;
  resolvedRequestType?: TypeLike | null;
}

interface TypeLike {
  fieldsArray?: Array<{
    name: string;
    repeated?: boolean;
    type: string;
    resolvedType?: TypeLike | { values?: Record<string, number> } | null;
  }>;
}

function isService(value: unknown): value is ServiceLike {
  return Boolean(value && typeof value === "object" && "methods" in value);
}

function streamingOf(method: MethodLike): GrpcStreaming {
  if (method.requestStream && method.responseStream) return "bidi";
  if (method.requestStream) return "client";
  if (method.responseStream) return "server";
  return "unary";
}

function templateOf(type: TypeLike | null | undefined): unknown {
  if (!type?.fieldsArray) return {};
  const out: Record<string, unknown> = {};
  for (const field of type.fieldsArray) {
    if (field.repeated) out[field.name] = [];
    else if (field.resolvedType && "fieldsArray" in field.resolvedType) out[field.name] = templateOf(field.resolvedType);
    else if (field.resolvedType && "values" in field.resolvedType) {
      out[field.name] = Object.keys(field.resolvedType.values || {})[0] || "";
    } else out[field.name] = scalarDefault(field.type);
  }
  return out;
}

function scalarDefault(type: string): unknown {
  if (type === "bool") return false;
  if (["int32", "int64", "uint32", "uint64", "sint32", "sint64", "fixed32", "fixed64", "sfixed32", "sfixed64", "float", "double"].includes(type)) {
    return 0;
  }
  if (type === "bytes") return "";
  return "";
}

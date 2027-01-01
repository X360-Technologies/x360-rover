import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import crypto from "node:crypto";
import fs from "node:fs";
import tls from "node:tls";
import forge from "node-forge";
import type { GrpcResponseStatus, HttpResponseData, RequestConfig, TlsOptions } from "../types.js";
import { RoverError } from "../errors.js";
import { safeJoin } from "../security/paths.js";
import { explainTlsError, looksLikeTlsFailure } from "../http/tls-error.js";
import { protocolResponse } from "./session.js";
import { grpcResponseStatus } from "./grpc-status.js";

interface GrpcCallResult {
  body: unknown;
  status: GrpcResponseStatus;
}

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
    let result: GrpcCallResult;
    if (streaming === "server") {
      result = await callServerStream(client, grpcConfig.method, payloads[0] ?? {}, signal, headers, deadlineMs);
    } else if (streaming === "client") {
      result = await callClientStream(client, grpcConfig.method, payloads, signal, headers, deadlineMs);
    } else if (streaming === "bidi") {
      result = await callBidi(client, grpcConfig.method, payloads, signal, headers, deadlineMs);
    } else {
      result = await callUnary(client, grpcConfig.method, payloads[0] ?? {}, signal, headers, deadlineMs);
    }
    const httpStatus = result.status.code === 0 ? 200 : result.status.code;
    return protocolResponse(httpStatus, result.body, started, url, undefined, result.status);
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
  try {
    return new Service(target, channelCredentials(secure, tls)) as grpc.Client & Record<string, Function>;
  } catch (err) {
    if (err instanceof RoverError) throw err;
    throw explainTlsError(err);
  }
}

function channelCredentials(secure: boolean, tls?: TlsOptions): grpc.ChannelCredentials {
  if (!secure || tls?.insecure) return grpc.credentials.createInsecure();
  try {
    const root = tls?.caFile ? fs.readFileSync(tls.caFile) : null;
    const material = clientMaterial(tls);
    return grpc.credentials.createSsl(root, material.key, material.cert);
  } catch (err) {
    throw explainTlsError(err);
  }
}

function clientMaterial(tls?: TlsOptions): { key: Buffer | null; cert: Buffer | null } {
  if (tls?.pfxFile) return pemFromPfx(tls.pfxFile, tls.passphrase);
  const key = tls?.keyFile ? decryptPrivateKey(tls.keyFile, tls.passphrase) : null;
  const cert = tls?.certFile ? fs.readFileSync(tls.certFile) : null;
  if ((key && !cert) || (cert && !key)) {
    throw new RoverError("X360_TLS", "Client TLS needs both a certificate and a private key.");
  }
  return { key, cert };
}

function decryptPrivateKey(keyFile: string, passphrase?: string): Buffer {
  const raw = fs.readFileSync(keyFile);
  if (!raw.toString("utf8").includes("ENCRYPTED")) return raw;
  if (!passphrase) {
    throw new RoverError("X360_TLS", "The client private key is encrypted. Store the passphrase as a secret and try again.");
  }
  try {
    const key = crypto.createPrivateKey({ key: raw, passphrase });
    return Buffer.from(key.export({ type: "pkcs8", format: "pem" }));
  } catch (err) {
    throw explainTlsError(err);
  }
}

function pemFromPfx(pfxFile: string, passphrase?: string): { key: Buffer; cert: Buffer } {
  const pfx = fs.readFileSync(pfxFile);
  try {
    tls.createSecureContext({ pfx, passphrase });
    const asn1 = forge.asn1.fromDer(pfx.toString("binary"));
    const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, passphrase || "");
    const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
    const shrouded = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [];
    const plain = p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [];
    const cert = certBags.find((bag) => bag.cert)?.cert;
    const key = shrouded.find((bag) => bag.key)?.key || plain.find((bag) => bag.key)?.key;
    if (!cert || !key) throw new Error("PFX file did not contain a certificate and private key");
    return {
      cert: Buffer.from(forge.pki.certificateToPem(cert)),
      key: Buffer.from(forge.pki.privateKeyToPem(key)),
    };
  } catch (err) {
    throw explainTlsError(err);
  }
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
): Promise<GrpcCallResult> {
  return new Promise((resolve, reject) => {
    const call = invoke(client, method);
    const gate = callGate(method, resolve, reject);
    const rpc = call(payload, metadataOf(headers), callOptions(timeoutMs), (err: grpc.ServiceError | null, response: unknown) => {
      gate.complete(err, response);
    });
    rpc?.on?.("status", (status: grpc.StatusObject) => gate.status(status));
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
): Promise<GrpcCallResult> {
  return new Promise((resolve, reject) => {
    const stream = invoke(client, method)(payload, metadataOf(headers), callOptions(timeoutMs)) as grpc.ClientReadableStream<unknown>;
    const messages: unknown[] = [];
    const gate = callGate(method, resolve, reject);
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    stream.on("data", (message) => messages.push(message));
    stream.on("status", (status: grpc.StatusObject) => gate.status(status));
    stream.on("error", (err: grpc.ServiceError) => gate.complete(err, { messages }));
    stream.on("end", () => gate.complete(null, { messages }));
  });
}

function callClientStream(
  client: Record<string, Function>,
  method: string,
  payloads: unknown[],
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  timeoutMs?: number,
): Promise<GrpcCallResult> {
  return new Promise((resolve, reject) => {
    const gate = callGate(method, resolve, reject);
    const stream = invoke(client, method)(metadataOf(headers), callOptions(timeoutMs), (err: grpc.ServiceError | null, response: unknown) => {
      gate.complete(err, response);
    }) as grpc.ClientWritableStream<unknown>;
    stream.on("status", (status: grpc.StatusObject) => gate.status(status));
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
): Promise<GrpcCallResult> {
  return new Promise((resolve, reject) => {
    const stream = invoke(client, method)(metadataOf(headers), callOptions(timeoutMs)) as grpc.ClientDuplexStream<unknown, unknown>;
    const messages: unknown[] = [];
    const gate = callGate(method, resolve, reject);
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    stream.on("data", (message) => messages.push(message));
    stream.on("status", (status: grpc.StatusObject) => gate.status(status));
    stream.on("error", (err: grpc.ServiceError) => gate.complete(err, { messages }));
    stream.on("end", () => gate.complete(null, { messages }));
    for (const payload of payloads) stream.write(payload);
    stream.end();
  });
}

function callGate(
  method: string,
  resolve: (result: GrpcCallResult) => void,
  reject: (err: Error) => void,
): {
  status: (status: grpc.StatusObject) => void;
  complete: (err: grpc.ServiceError | null, body: unknown) => void;
} {
  let trailer: grpc.StatusObject | undefined;
  let err: grpc.ServiceError | null | undefined;
  let body: unknown;
  let done = false;
  const flush = () => {
    if (done || err === undefined || !trailer) return;
    done = true;
    finishCall(method, err, body, trailer, resolve, reject);
  };
  return {
    status(status) {
      trailer = status;
      if (err === undefined && status.code !== 0) {
        err = Object.assign(new Error(status.details || grpcStatusNameSafe(status.code)), {
          code: status.code,
          details: status.details,
          metadata: status.metadata,
        }) as grpc.ServiceError;
      }
      flush();
    },
    complete(nextErr, nextBody) {
      err = nextErr;
      body = nextBody;
      if (!trailer) {
        setTimeout(() => {
          if (done || err === undefined) return;
          done = true;
          finishCall(method, err, body, trailer, resolve, reject);
        }, 20);
        return;
      }
      flush();
    },
  };
}

function grpcStatusNameSafe(code: number): string {
  return grpcResponseStatus(code, "").status;
}

function finishCall(
  method: string,
  err: grpc.ServiceError | null,
  body: unknown,
  trailer: grpc.StatusObject | undefined,
  resolve: (result: GrpcCallResult) => void,
  reject: (err: Error) => void,
): void {
  const message = err?.message || trailer?.details || "";
  if (looksLikeTlsFailure(message)) {
    reject(explainTlsError(new Error(message)));
    return;
  }
  if (err && typeof err.code !== "number") {
    reject(new RoverError("X360_NETWORK", `gRPC ${method} failed: ${err.message}`));
    return;
  }
  const code = err?.code ?? trailer?.code ?? 0;
  const details = err?.details || trailer?.details || "";
  const metadata = err?.metadata || trailer?.metadata;
  const status = grpcResponseStatus(code, details, metadata, err?.message || details);
  if (code === 0) {
    resolve({ body, status });
    return;
  }
  resolve({
    body: body && typeof body === "object" && "messages" in (body as object) ? body : { error: status.message, details: status.details },
    status,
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

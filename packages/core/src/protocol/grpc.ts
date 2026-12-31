import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import type { HttpResponseData, RequestConfig } from "../types.js";
import { RoverError } from "../errors.js";
import { safeJoin } from "../security/paths.js";
import { protocolResponse } from "./session.js";

export async function runGrpc(
  request: RequestConfig,
  url: string,
  collectionDir: string,
  started: number,
  signal?: AbortSignal,
): Promise<HttpResponseData> {
  const grpcConfig = request.grpc;
  if (!grpcConfig?.service || !grpcConfig.method) {
    throw new RoverError("X360_CONFIG", "gRPC requests need grpc.service and grpc.method");
  }
  const target = url.replace(/^grpc:\/\//i, "").replace(/^https?:\/\//i, "");
  const client = await createClient(grpcConfig, collectionDir, target);
  const payload = grpcConfig.message ? JSON.parse(grpcConfig.message) : {};
  const streaming = grpcConfig.streaming === "server";

  try {
    if (streaming) {
      const messages = await callServerStream(client, grpcConfig.method, payload, signal);
      return protocolResponse(200, { messages }, started, url);
    }
    const message = await callUnary(client, grpcConfig.method, payload, signal);
    return protocolResponse(200, message, started, url);
  } finally {
    client.close();
  }
}

async function createClient(
  config: NonNullable<RequestConfig["grpc"]>,
  collectionDir: string,
  target: string,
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
    const protoPath = path.isAbsolute(config.protoPath) ? config.protoPath : safeJoin(collectionDir, config.protoPath);
    const definition = await protoLoader.load(protoPath, options);
    loaded = grpc.loadPackageDefinition(definition) as Record<string, unknown>;
  } else {
    const { GrpcReflection } = await import("grpc-js-reflection-client");
    const reflection = new GrpcReflection(target, grpc.credentials.createInsecure());
    const descriptor = await reflection.getDescriptorBySymbol(config.service);
    loaded = descriptor.getPackageObject(options) as Record<string, unknown>;
  }
  const Service = findService(loaded, config.service);
  if (!Service) throw new RoverError("X360_CONFIG", `gRPC service ${config.service} was not found in the proto file`);
  return new Service(target, grpc.credentials.createInsecure()) as grpc.Client & Record<string, Function>;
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
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (typeof client[method] !== "function") {
      reject(new RoverError("X360_CONFIG", `gRPC method ${method} was not found`));
      return;
    }
    const call = client[method](payload, (err: grpc.ServiceError | null, response: unknown) => {
      if (err) reject(new RoverError("X360_NETWORK", `gRPC ${method} failed: ${err.message}`));
      else resolve(response);
    });
    signal?.addEventListener("abort", () => call?.cancel?.(), { once: true });
  });
}

function callServerStream(
  client: Record<string, Function>,
  method: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    if (typeof client[method] !== "function") {
      reject(new RoverError("X360_CONFIG", `gRPC method ${method} was not found`));
      return;
    }
    const messages: unknown[] = [];
    const stream = client[method](payload) as grpc.ClientReadableStream<unknown>;
    signal?.addEventListener("abort", () => stream.cancel(), { once: true });
    stream.on("data", (message) => messages.push(message));
    stream.on("error", (err) => reject(new RoverError("X360_NETWORK", `gRPC stream failed: ${err.message}`)));
    stream.on("end", () => resolve(messages));
  });
}

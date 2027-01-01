import type { GrpcResponseStatus, HttpResponseData, RequestConfig, TimingBreakdown } from "../types.js";
import { runWebSocket } from "./websocket.js";
import { runSse } from "./sse.js";
import { runGrpc } from "./grpc.js";

export async function runProtocol(
  request: RequestConfig,
  url: string,
  headers: Record<string, string>,
  collectionDir: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  tls?: import("../types.js").TlsOptions,
): Promise<HttpResponseData> {
  const started = Date.now();
  const protocol = request.protocol || "http";
  if (protocol === "websocket") return runWebSocket(request, url, headers, started, signal);
  if (protocol === "sse") return runSse(request, url, headers, started, signal);
  if (protocol === "grpc") return runGrpc(request, url, collectionDir, started, signal, headers, timeoutMs, tls);
  throw new Error(`Unsupported protocol ${protocol}`);
}

export function protocolResponse(
  status: number,
  body: unknown,
  started: number,
  url: string,
  timings?: Partial<TimingBreakdown>,
  grpc?: GrpcResponseStatus,
): HttpResponseData {
  const bodyText = typeof body === "string" ? body : JSON.stringify(body, null, 2);
  const totalMs = Date.now() - started;
  return {
    status,
    statusText: grpc ? grpc.statusText : status < 400 ? "OK" : "Error",
    grpc,
    headers: { "content-type": "application/json" },
    bodyText,
    bodyJson: typeof body === "string" ? undefined : body,
    timeMs: totalMs,
    sizeBytes: Buffer.byteLength(bodyText),
    url,
    timeline: {
      resolvedUrl: url,
      requestHeaders: {},
      redirects: [],
      timings: { totalMs, ...timings },
    },
  };
}

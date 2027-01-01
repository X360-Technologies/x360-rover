import type { GrpcResponseStatus } from "../types.js";

export const GRPC_STATUS_NAMES = [
  "OK",
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
  "UNAUTHENTICATED",
] as const;

export function grpcStatusName(code: number): string {
  return GRPC_STATUS_NAMES[code] || "UNKNOWN";
}

export function grpcStatusCode(name: string): number | undefined {
  const index = GRPC_STATUS_NAMES.indexOf(name.toUpperCase() as (typeof GRPC_STATUS_NAMES)[number]);
  return index >= 0 ? index : undefined;
}

export function metadataRecord(metadata: { getMap?: () => Record<string, unknown> } | undefined): Record<string, string> {
  const map = metadata?.getMap?.() || {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(map)) {
    if (Buffer.isBuffer(value)) out[key] = value.toString("base64");
    else if (value != null) out[key] = String(value);
  }
  return out;
}

export function grpcResponseStatus(
  code: number,
  details: string,
  metadata?: { getMap?: () => Record<string, unknown> },
  message?: string,
): GrpcResponseStatus {
  const status = grpcStatusName(code);
  const text = details || message || status;
  return {
    code,
    status,
    statusText: status,
    message: message || text,
    details: details || "",
    trailers: metadataRecord(metadata),
  };
}

export function matchesGrpcStatus(actual: GrpcResponseStatus | undefined, expected: unknown): boolean {
  if (!actual) return false;
  if (typeof expected === "number") return actual.code === expected;
  if (typeof expected !== "string") return false;
  const trimmed = expected.trim();
  if (/^\d+$/.test(trimmed)) return actual.code === Number(trimmed);
  return actual.status === trimmed.toUpperCase();
}

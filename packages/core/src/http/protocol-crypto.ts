import { createHash, createHmac } from "node:crypto";

/**
 * Protocol-mandated request signatures. These hashes authenticate one HTTP
 * request. They are not password storage and are not used to persist secrets.
 */
export function protocolSha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function protocolSha256Base64(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("base64");
}

export function protocolSha1Base64(data: string | Buffer): string {
  return createHash("sha1").update(data).digest("base64");
}

export function protocolHmac(
  algorithm: "sha1" | "sha256" | "md5",
  key: string | Buffer,
  data: string | Buffer,
): Buffer {
  return createHmac(algorithm, key).update(data).digest();
}

export function protocolHmacBase64(algorithm: "sha1" | "sha256", key: string | Buffer, data: string | Buffer): string {
  return createHmac(algorithm, key).update(data).digest("base64");
}

export function protocolHmacHex(algorithm: "sha256", key: string | Buffer, data: string | Buffer): string {
  return createHmac(algorithm, key).update(data).digest("hex");
}

import { createHmac, createSign, createPrivateKey, constants } from "node:crypto";

export function signJwt(
  claims: Record<string, unknown>,
  algorithm: string,
  key: string,
  header: Record<string, unknown> = {},
): string {
  const alg = algorithm.toUpperCase();
  const encodedHeader = b64url(JSON.stringify({ alg, typ: "JWT", ...header }));
  const encodedPayload = b64url(JSON.stringify(claims));
  const input = `${encodedHeader}.${encodedPayload}`;
  return `${input}.${b64url(sign(input, alg, key))}`;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | undefined {
  const part = token.split(".")[1];
  if (!part) return undefined;
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function sign(input: string, alg: string, key: string): Buffer {
  if (alg.startsWith("HS")) {
    const hash = alg === "HS384" ? "sha384" : alg === "HS512" ? "sha512" : "sha256";
    return createHmac(hash, key).update(input).digest();
  }
  const hash = alg.endsWith("384") ? "RSA-SHA384" : alg.endsWith("512") ? "RSA-SHA512" : "RSA-SHA256";
  if (alg.startsWith("RS")) return createSign(hash).update(input).sign(key);
  if (alg.startsWith("PS")) {
    return createSign(hash).update(input).sign({
      key,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
    });
  }
  if (alg.startsWith("ES")) {
    const ecHash = alg === "ES384" ? "sha384" : alg === "ES512" ? "sha512" : "sha256";
    const der = createSign(ecHash).update(input).sign(createPrivateKey(key));
    return derToJose(der, alg === "ES512" ? 66 : alg === "ES384" ? 48 : 32);
  }
  throw new Error(`Unsupported JWT algorithm ${alg}`);
}

function derToJose(der: Buffer, size: number): Buffer {
  let offset = 2;
  if (der[1] & 0x80) offset += der[1] & 0x7f;
  const readInt = () => {
    if (der[offset] !== 0x02) throw new Error("Invalid ECDSA signature");
    const len = der[offset + 1];
    let start = offset + 2;
    let end = start + len;
    while (end - start > size && der[start] === 0) start += 1;
    const slice = der.subarray(start, end);
    offset = end;
    return slice.length === size ? slice : Buffer.concat([Buffer.alloc(size - slice.length), slice]);
  };
  return Buffer.concat([readInt(), readInt()]);
}

function b64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

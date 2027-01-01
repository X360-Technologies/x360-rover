import { createHash, randomBytes } from "node:crypto";
import { protocolMd5Hex, protocolSha256Hex } from "./protocol-crypto.js";

export function buildDigestHeader(
  challenge: string,
  method: string,
  url: string,
  username: string,
  password: string,
  body = "",
): string | undefined {
  const params = parseChallenge(challenge);
  if (!params.realm || !params.nonce) return undefined;
  const parsed = new URL(url);
  const uri = `${parsed.pathname}${parsed.search}`;
  const algorithm = (params.algorithm || "MD5").toUpperCase();
  const hashName = digestHashName(algorithm);
  if (!hashName) return undefined;
  const ha1Base = digestHash(hashName, `${username}:${params.realm}:${password}`);
  const cnonce = randomBytes(8).toString("hex");
  const nc = "00000001";
  const ha1 = algorithm.endsWith("-SESS") ? digestHash(hashName, `${ha1Base}:${params.nonce}:${cnonce}`) : ha1Base;
  const offered = (params.qop || "").split(",").map((item) => item.trim()).filter(Boolean);
  const qop = offered.includes("auth") ? "auth" : offered.includes("auth-int") ? "auth-int" : offered[0];
  const ha2 = qop === "auth-int"
    ? digestHash(hashName, `${method}:${uri}:${digestHash(hashName, body)}`)
    : digestHash(hashName, `${method}:${uri}`);
  const response = qop
    ? digestHash(hashName, `${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : digestHash(hashName, `${ha1}:${params.nonce}:${ha2}`);
  const parts = [
    `username="${username}"`,
    `realm="${params.realm}"`,
    `nonce="${params.nonce}"`,
    `uri="${uri}"`,
    `response="${response}"`,
    `algorithm=${algorithm}`,
  ];
  if (params.opaque) parts.push(`opaque="${params.opaque}"`);
  if (qop) {
    parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  }
  return `Digest ${parts.join(", ")}`;
}

function parseChallenge(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = header.replace(/^Digest\s+/i, "");
  const re = /(\w+)=(?:"([^"]*)"|([^,]*))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body))) {
    out[match[1].toLowerCase()] = (match[2] ?? match[3] ?? "").trim();
  }
  return out;
}

/** RFC 7616 digest algorithms. MD5 remains only when the server challenge requires it. */
function digestHashName(algorithm: string): "md5" | "sha256" | "sha512-256" | undefined {
  if (algorithm === "MD5" || algorithm === "MD5-SESS") return "md5";
  if (algorithm === "SHA-256" || algorithm === "SHA-256-SESS") return "sha256";
  if (algorithm === "SHA-512-256" || algorithm === "SHA-512-256-SESS") return "sha512-256";
  return undefined;
}

function digestHash(algorithm: "md5" | "sha256" | "sha512-256", value: string): string {
  if (algorithm === "md5") return protocolMd5Hex(value);
  if (algorithm === "sha256") return protocolSha256Hex(value);
  return createHash(algorithm).update(value).digest("hex");
}

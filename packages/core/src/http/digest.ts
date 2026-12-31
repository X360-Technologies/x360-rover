import { createHash, randomBytes } from "node:crypto";

export function buildDigestHeader(
  challenge: string,
  method: string,
  url: string,
  username: string,
  password: string,
): string | undefined {
  const params = parseChallenge(challenge);
  if (!params.realm || !params.nonce) return undefined;
  const parsed = new URL(url);
  const uri = `${parsed.pathname}${parsed.search}`;
  const algorithm = (params.algorithm || "MD5").toUpperCase();
  if (algorithm !== "MD5" && algorithm !== "MD5-SESS") return undefined;
  const ha1Base = md5(`${username}:${params.realm}:${password}`);
  const cnonce = randomBytes(8).toString("hex");
  const nc = "00000001";
  const ha1 = algorithm === "MD5-SESS" ? md5(`${ha1Base}:${params.nonce}:${cnonce}`) : ha1Base;
  const qop = params.qop?.split(",")[0]?.trim();
  const ha2 = md5(`${method}:${uri}`);
  const response = qop ? md5(`${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${params.nonce}:${ha2}`);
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

function md5(value: string): string {
  return createHash("md5").update(value).digest("hex");
}

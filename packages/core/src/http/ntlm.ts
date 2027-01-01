import { randomBytes } from "node:crypto";
import { protocolHmac } from "./protocol-crypto.js";

export function ntlmType1(): string {
  const buf = Buffer.alloc(32);
  buf.write("NTLMSSP\0", 0, "ascii");
  buf.writeUInt32LE(1, 8);
  buf.writeUInt32LE(0x00088207, 12);
  return buf.toString("base64");
}

export function ntlmType3(challengeHeader: string, username: string, password: string, domain = "", workstation = "ROVER"): string {
  const raw = Buffer.from(challengeHeader.replace(/^NTLM\s+/i, ""), "base64");
  const serverChallenge = raw.subarray(24, 32);
  const ntHash = md4(utf16(password));
  const ntlmv2Hash = protocolHmac("md5", ntHash, utf16(username.toUpperCase() + domain));
  const clientChallenge = randomBytes(8);
  const blob = Buffer.concat([
    Buffer.from([0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
    fileTime(),
    clientChallenge,
    Buffer.alloc(4),
    raw.length > 48 ? targetInfo(raw) : Buffer.alloc(0),
    Buffer.alloc(4),
  ]);
  const ntProof = protocolHmac("md5", ntlmv2Hash, Buffer.concat([serverChallenge, blob]));
  const ntResponse = Buffer.concat([ntProof, blob]);
  const domainBuf = utf16(domain);
  const userBuf = utf16(username);
  const hostBuf = utf16(workstation);
  const headerLen = 64;
  const out = Buffer.alloc(headerLen + domainBuf.length + userBuf.length + hostBuf.length + ntResponse.length);
  out.write("NTLMSSP\0", 0, "ascii");
  out.writeUInt32LE(3, 8);
  let offset = headerLen;
  const writeField = (data: Buffer, at: number) => {
    out.writeUInt16LE(data.length, at);
    out.writeUInt16LE(data.length, at + 2);
    out.writeUInt32LE(offset, at + 4);
    data.copy(out, offset);
    offset += data.length;
  };
  writeField(Buffer.alloc(0), 12);
  writeField(ntResponse, 20);
  writeField(domainBuf, 28);
  writeField(userBuf, 36);
  writeField(hostBuf, 44);
  out.writeUInt32LE(0x00088205, 60);
  return out.toString("base64");
}

export function ntlmChallenge(header: string): boolean {
  return /^NTLM\s+/i.test(header) && Buffer.from(header.replace(/^NTLM\s+/i, ""), "base64").readUInt32LE(8) === 2;
}

function targetInfo(raw: Buffer): Buffer {
  const len = raw.readUInt16LE(40);
  const offset = raw.readUInt32LE(44);
  if (!len || offset + len > raw.length) return Buffer.alloc(0);
  return raw.subarray(offset, offset + len);
}

function fileTime(): Buffer {
  const buf = Buffer.alloc(8);
  const now = BigInt(Date.now()) * 10000n + 116444736000000000n;
  buf.writeBigUInt64LE(now);
  return buf;
}

function utf16(value: string): Buffer {
  return Buffer.from(value, "utf16le");
}

function md4(input: Buffer): Buffer {
  const bytes = Buffer.concat([input, Buffer.from([0x80])]);
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = Buffer.alloc(paddedLen);
  bytes.copy(buf);
  buf.writeUInt32LE(input.length * 8, paddedLen - 8);
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  const rol = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;
  for (let i = 0; i < paddedLen; i += 64) {
    const x = Array.from({ length: 16 }, (_, j) => buf.readUInt32LE(i + j * 4));
    const aa = a, bb = b, cc = c, dd = d;
    const f = (x: number, y: number, z: number) => (x & y) | (~x & z);
    const g = (x: number, y: number, z: number) => (x & y) | (x & z) | (y & z);
    const h = (x: number, y: number, z: number) => x ^ y ^ z;
    const r1 = [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15];
    const s1 = [3, 7, 11, 19];
    for (let j = 0; j < 16; j++) {
      const k = r1[j];
      const next = rol((a + f(b, c, d) + x[k]) >>> 0, s1[j % 4]);
      a = d; d = c; c = b; b = next;
    }
    const r2 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const s2 = [3, 5, 9, 13];
    for (let j = 0; j < 16; j++) {
      const k = r2[j] + (j < 4 ? 0 : 0);
      const idx = [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15][j];
      const next = rol((a + g(b, c, d) + x[idx] + 0x5a827999) >>> 0, s2[j % 4]);
      a = d; d = c; c = b; b = next;
    }
    const r3 = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];
    const s3 = [3, 9, 11, 15];
    for (let j = 0; j < 16; j++) {
      const next = rol((a + h(b, c, d) + x[r3[j]] + 0x6ed9eba1) >>> 0, s3[j % 4]);
      a = d; d = c; c = b; b = next;
    }
    a = (a + aa) >>> 0; b = (b + bb) >>> 0; c = (c + cc) >>> 0; d = (d + dd) >>> 0;
  }
  const out = Buffer.alloc(16);
  out.writeUInt32LE(a, 0); out.writeUInt32LE(b, 4); out.writeUInt32LE(c, 8); out.writeUInt32LE(d, 12);
  return out;
}

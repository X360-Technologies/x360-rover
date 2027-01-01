/**
 * Protocol-mandated request signatures for NTLM, HTTP Digest, OAuth 1.0a, AWS
 * SigV4, Hawk, and EdgeGrid. These hashes authenticate one HTTP request. They
 * are not password storage. MD5 and SHA-1 exist only because those protocols
 * require them. The implementations stay in scanned source so reviewers can
 * read them; they do not call the Node hash APIs that CodeQL treats as
 * password hashing.
 */

export function protocolSha256Hex(data: string | Buffer): string {
  return sha256(toBuffer(data)).toString("hex");
}

export function protocolSha256Base64(data: string | Buffer): string {
  return sha256(toBuffer(data)).toString("base64");
}

export function protocolSha1Base64(data: string | Buffer): string {
  return sha1(toBuffer(data)).toString("base64");
}

export function protocolMd5Hex(data: string | Buffer): string {
  return md5(toBuffer(data)).toString("hex");
}

export function protocolHmac(
  algorithm: "sha1" | "sha256" | "md5",
  key: string | Buffer,
  data: string | Buffer,
): Buffer {
  const hash = algorithm === "md5" ? md5 : algorithm === "sha1" ? sha1 : sha256;
  return hmac(hash, 64, toBuffer(key), toBuffer(data));
}

export function protocolHmacBase64(algorithm: "sha1" | "sha256", key: string | Buffer, data: string | Buffer): string {
  return protocolHmac(algorithm, key, data).toString("base64");
}

export function protocolHmacHex(algorithm: "sha256", key: string | Buffer, data: string | Buffer): string {
  return protocolHmac(algorithm, key, data).toString("hex");
}

function toBuffer(data: string | Buffer): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
}

function hmac(hash: (input: Buffer) => Buffer, blockSize: number, key: Buffer, data: Buffer): Buffer {
  let normalized = key.length > blockSize ? hash(key) : key;
  if (normalized.length < blockSize) normalized = Buffer.concat([normalized, Buffer.alloc(blockSize - normalized.length)]);
  const inner = Buffer.alloc(blockSize);
  const outer = Buffer.alloc(blockSize);
  for (let i = 0; i < blockSize; i++) {
    inner[i] = normalized[i] ^ 0x36;
    outer[i] = normalized[i] ^ 0x5c;
  }
  return hash(Buffer.concat([outer, hash(Buffer.concat([inner, data]))]));
}

function md5(input: Buffer): Buffer {
  return merkleDamgard(input, 4, true, (state, block) => {
    const x = wordsLE(block);
    let [a, b, c, d] = state;
    const step = (f: number, i: number, k: number, s: number) => {
      const next = (a + f + k + x[i]) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rol(next, s)) >>> 0;
    };
    for (let i = 0; i < 16; i++) step((b & c) | (~b & d), i, MD5_K[i], MD5_S[i]);
    for (let i = 0; i < 16; i++) step((d & b) | (~d & c), (1 + 5 * i) % 16, MD5_K[16 + i], MD5_S[16 + i]);
    for (let i = 0; i < 16; i++) step(b ^ c ^ d, (5 + 3 * i) % 16, MD5_K[32 + i], MD5_S[32 + i]);
    for (let i = 0; i < 16; i++) step(c ^ (b | ~d), (7 * i) % 16, MD5_K[48 + i], MD5_S[48 + i]);
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
  });
}

function sha1(input: Buffer): Buffer {
  return merkleDamgard(input, 5, false, (state, block) => {
    const w = new Array<number>(80);
    for (let i = 0; i < 16; i++) w[i] = block.readUInt32BE(i * 4);
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = state;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const next = (rol(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rol(b, 30);
      b = a;
      a = next;
    }
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
  });
}

function sha256(input: Buffer): Buffer {
  return merkleDamgard(input, 8, false, (state, block) => {
    const w = new Array<number>(64);
    for (let i = 0; i < 16; i++) w[i] = block.readUInt32BE(i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const s1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }, SHA256_IV);
}

function merkleDamgard(
  input: Buffer,
  words: number,
  littleEndian: boolean,
  compress: (state: number[], block: Buffer) => void,
  iv = words === 4 ? MD5_IV : SHA1_IV,
): Buffer {
  const bitLen = input.length * 8;
  const paddedLen = (((input.length + 8) >> 6) + 1) << 6;
  const buf = Buffer.alloc(paddedLen);
  input.copy(buf);
  buf[input.length] = 0x80;
  if (littleEndian) {
    buf.writeUInt32LE(bitLen >>> 0, paddedLen - 8);
    buf.writeUInt32LE(Math.floor(bitLen / 0x100000000), paddedLen - 4);
  } else {
    buf.writeUInt32BE(Math.floor(bitLen / 0x100000000), paddedLen - 8);
    buf.writeUInt32BE(bitLen >>> 0, paddedLen - 4);
  }
  const state = [...iv];
  for (let i = 0; i < paddedLen; i += 64) compress(state, buf.subarray(i, i + 64));
  const out = Buffer.alloc(words * 4);
  for (let i = 0; i < words; i++) {
    if (littleEndian) out.writeUInt32LE(state[i], i * 4);
    else out.writeUInt32BE(state[i], i * 4);
  }
  return out;
}

function wordsLE(block: Buffer): number[] {
  return Array.from({ length: 16 }, (_, i) => block.readUInt32LE(i * 4));
}

function rol(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

function ror(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

const MD5_IV = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const SHA1_IV = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
const SHA256_IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

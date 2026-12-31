#!/usr/bin/env node
import { createPrivateKey, sign } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = parseArgs(process.argv.slice(2));
if (!args.licensee || !args.out || !args.key) {
  console.error(`Usage:
  node sign-license.mjs --licensee "Acme" --plan ci --seats 10 --days 365 --key /secure/path/private.pem --out ./acme.lic

--key must be the owner-held Ed25519 private key. Do not place that key in this repository.
This tool is not shipped in the published npm package.`);
  process.exit(1);
}

const keyPath = path.resolve(args.key);
const privateKey = createPrivateKey(fs.readFileSync(keyPath));
const now = Math.floor(Date.now() / 1000);
const days = Number(args.days || 365);
const kid = args.kid || "x360-prod-2027";
const payload = {
  iss: "X360 AI Tech",
  licensee: args.licensee,
  plan: args.plan || "ci",
  seats: Number(args.seats || 1),
  iat: now,
  exp: now + days * 24 * 60 * 60,
  kid,
};
const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
const signature = sign(null, Buffer.from(payloadB64, "utf8"), privateKey).toString("base64url");
const token = `x360lic.v2.${kid}.${payloadB64}.${signature}`;
fs.writeFileSync(path.resolve(args.out), token + "\n");
console.log(token);
console.error(`Wrote license for ${payload.licensee} to ${args.out}`);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      out[a.slice(2)] = argv[i + 1];
      i++;
    }
  }
  return out;
}

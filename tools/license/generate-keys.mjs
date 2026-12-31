#!/usr/bin/env node
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = parseArgs(process.argv.slice(2));
if (!args.out) {
  console.error(`Usage:
  node generate-keys.mjs --out /secure/path/outside-the-repo

Writes public.pem, private.pem, and public.spki.b64. Keep private.pem off this repository.`);
  process.exit(1);
}

const outDir = path.resolve(args.out);
fs.mkdirSync(outDir, { recursive: true });

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
fs.writeFileSync(path.join(outDir, "public.pem"), publicKey.export({ type: "spki", format: "pem" }));
fs.writeFileSync(path.join(outDir, "private.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
fs.writeFileSync(path.join(outDir, "public.spki.b64"), spki + "\n");

console.log(`Wrote Ed25519 key pair to ${outDir}`);
console.log("Public key SPKI base64:");
console.log(spki);
console.log("Keep private.pem secret. Do not commit it.");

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

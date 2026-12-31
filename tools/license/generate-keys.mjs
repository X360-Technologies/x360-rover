#!/usr/bin/env node
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(dir, "keys");
fs.mkdirSync(outDir, { recursive: true });

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
fs.writeFileSync(path.join(outDir, "public.pem"), publicKey.export({ type: "spki", format: "pem" }));
fs.writeFileSync(path.join(outDir, "private.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
fs.writeFileSync(path.join(outDir, "public.spki.b64"), spki + "\n");

console.log("Wrote Ed25519 key pair to tools/license/keys/");
console.log("Embed this SPKI base64 in packages/cli/src/license.ts:");
console.log(spki);
console.log("Keep private.pem secret. Do not publish it.");

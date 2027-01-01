import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { loadCollection, saveCollection } from "../src/format/yaml.js";
import { runCollection } from "../src/runner/run.js";
import { generateTlsBundle } from "./helpers/certs.js";
import { startProxyServer } from "./helpers/mock-server.js";
import https from "node:https";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("1.2.1 network edge cases", () => {
  it("honors proxy bypass, reports DNS failure, reset, and cancellation", async () => {
    const target = http.createServer((_req, res) => res.end("direct"));
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", () => resolve()));
    const targetPort = (target.address() as { port: number }).port;
    const proxy = await startProxyServer();
    try {
      const direct = await sendPrepared(
        await prepareRequest({ method: "GET", url: `http://127.0.0.1:${targetPort}/x` }, ctx, {}, "."),
        { proxyUrl: proxy.url, noProxy: "127.0.0.1", cookies: false },
      );
      expect(direct.bodyText).toBe("direct");
      expect(proxy.hits.length).toBe(0);
      const viaProxy = await sendPrepared(
        await prepareRequest({ method: "GET", url: `http://127.0.0.1:${targetPort}/x` }, ctx, {}, "."),
        { proxyUrl: proxy.url, cookies: false },
      );
      expect(viaProxy.bodyText).toBe("direct");
      expect(proxy.hits.length).toBe(1);
    } finally {
      await close(target);
      await proxy.close();
    }

    await expect(sendPrepared(await prepareRequest({ method: "GET", url: "http://does-not-exist.invalid/" }, ctx, {}, "."), { cookies: false }))
      .rejects.toThrow(/DNS|ENOTFOUND|fetch failed/i);

    const reset = http.createServer((req) => req.socket.destroy());
    await new Promise<void>((resolve) => reset.listen(0, "127.0.0.1", () => resolve()));
    const resetPort = (reset.address() as { port: number }).port;
    await expect(sendPrepared(await prepareRequest({ method: "GET", url: `http://127.0.0.1:${resetPort}/` }, ctx, {}, "."), { cookies: false }))
      .rejects.toThrow();
    await close(reset);

    const slow = http.createServer((_req, res) => setTimeout(() => res.end("late"), 2000));
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", () => resolve()));
    const slowPort = (slow.address() as { port: number }).port;
    const controller = new AbortController();
    const pending = sendPrepared(
      await prepareRequest({ method: "GET", url: `http://127.0.0.1:${slowPort}/` }, ctx, {}, "."),
      { cookies: false, signal: controller.signal },
    );
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toThrow(/cancel/i);
    await close(slow);
  }, 20000);

  it("accepts a custom CA, rejects an expired certificate, and handles 304", async () => {
    const tls = generateTlsBundle();
    const server = https.createServer({ key: fs.readFileSync(tls.serverKey), cert: fs.readFileSync(tls.serverCert) }, (req, res) => {
      if (req.headers["if-none-match"] === "abc") {
        res.statusCode = 304;
        res.end();
        return;
      }
      res.setHeader("etag", "abc");
      res.end("fresh");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    try {
      const ok = await sendPrepared(
        await prepareRequest({ method: "GET", url: `https://127.0.0.1:${port}/` }, ctx, {}, "."),
        { cookies: false, tls: { caFile: tls.caCert } },
      );
      expect(ok.status).toBe(200);
      const cached = await sendPrepared(
        await prepareRequest({ method: "GET", url: `https://127.0.0.1:${port}/`, headers: [{ name: "If-None-Match", value: "abc" }] }, ctx, {}, "."),
        { cookies: false, tls: { caFile: tls.caCert } },
      );
      expect(cached.status).toBe(304);
      expect(cached.bodyText).toBe("");
    } finally {
      await close(server);
    }

    const expiredDir = fs.mkdtempSync(path.join(os.tmpdir(), "expired-"));
    const { execFileSync } = await import("node:child_process");
    execFileSync("python3", ["-c", `
from datetime import datetime, timedelta, timezone
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")])
cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
  .serial_number(1).not_valid_before(datetime(2020,1,1,tzinfo=timezone.utc)).not_valid_after(datetime(2020,1,2,tzinfo=timezone.utc))
  .sign(key, hashes.SHA256()))
open("old.key","wb").write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
open("old.crt","wb").write(cert.public_bytes(serialization.Encoding.PEM))
`], { cwd: expiredDir });
    const expired = https.createServer({ key: fs.readFileSync(path.join(expiredDir, "old.key")), cert: fs.readFileSync(path.join(expiredDir, "old.crt")) }, (_req, res) => res.end("old"));
    await new Promise<void>((resolve) => expired.listen(0, "127.0.0.1", () => resolve()));
    const expiredPort = (expired.address() as { port: number }).port;
    await expect(sendPrepared(
      await prepareRequest({ method: "GET", url: `https://127.0.0.1:${expiredPort}/` }, ctx, {}, "."),
      { cookies: false },
    )).rejects.toThrow(/TLS|certificate|expired/i);
    await close(expired);
  }, 20000);

  it("loads CRLF files, paths with spaces, and a 1000-request collection", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360 space "));
    saveCollection(dir, { kind: "collection", name: "spaces", version: 1, baseUrl: "http://127.0.0.1" });
    fs.writeFileSync(path.join(dir, "crlf.x360.yaml"), "kind: request\r\nname: crlf\r\nrequest:\r\n  method: GET\r\n  url: /crlf\r\n");
    expect(loadCollection(dir).requests[0]?.data.name).toBe("crlf");
    for (let i = 0; i < 1000; i++) {
      fs.writeFileSync(path.join(dir, `${String(i).padStart(4, "0")}.x360.yaml`), `kind: request\nname: r${i}\nrequest:\n  method: GET\n  url: /${i}\n`);
    }
    const started = Date.now();
    const loaded = loadCollection(dir);
    expect(loaded.requests.length).toBe(1001);
    expect(Date.now() - started).toBeLessThan(15000);
  }, 20000);
});

function close(server: http.Server | https.Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

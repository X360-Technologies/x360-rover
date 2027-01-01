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

const EXPIRED_CERT = `-----BEGIN CERTIFICATE-----
MIICoTCCAYmgAwIBAgIBATANBgkqhkiG9w0BAQsFADAUMRIwEAYDVQQDDAkxMjcu
MC4wLjEwHhcNMjAwMTAxMDAwMDAwWhcNMjAwMTAyMDAwMDAwWjAUMRIwEAYDVQQD
DAkxMjcuMC4wLjEwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDVWe7B
i+rlGIto7+y8yeKsuugut597mVBTaE80fA/yMF5wwSt+CbS2gqFqtdusmJYiW6yP
xCuPaEVsWLr7orEexDLFPp1gLLd7G5qKl6jJ5P108x5MimkFHLv3cJ1N1JNFQGGN
087xJ1l4g8JKVnE34U8pnWmZd7WlDiasyE4utnGrf6FpvFsObxxcLcpJybFtuTMZ
iP5oB61Qa4ohoyyjrmCfb/U80aJtJbTxiL+5MP8RtBfGmLXG4yCXdfVU/4dnThdT
79bXzjuqB9uHT8iPeiXsbdA9qeqMUGqJ9J8rHvvLMUqPbFDjBsNrxbq/kglYH/vj
6ASMYRErdyv1hHm5AgMBAAEwDQYJKoZIhvcNAQELBQADggEBAMrqOVsaqCSZs5ll
U+H1YxkyLP46YhpXQHcDJMDgjgHO91S8KWKcdvfZpin+5AeCE8qZ6h3fJV8uasTF
pip9ev7bb+Hhbcie0ZYi9nMuGG05HhibhezOtF4+2d/7GGfJ3QsZQ4CC2Tqru7MH
LOcKERDyfkIWarIY8cAZfbuOLL/NJggl5k/ruJSrlzkad3McOWqh/n/0hihVSbb8
FnMhOiq3O+2u3EwZZX/FfvuKTTJNconNRMev0cxbm21gBPqIAY4xT7F56K9q0zoF
p4NNCjOWQhOLxmkJQjOaaUl7dDlFqSeBF/28U47XeUATBNlenpfs6UggyaGhJndx
tK1kXXY=
-----END CERTIFICATE-----
`;

const EXPIRED_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDVWe7Bi+rlGIto
7+y8yeKsuugut597mVBTaE80fA/yMF5wwSt+CbS2gqFqtdusmJYiW6yPxCuPaEVs
WLr7orEexDLFPp1gLLd7G5qKl6jJ5P108x5MimkFHLv3cJ1N1JNFQGGN087xJ1l4
g8JKVnE34U8pnWmZd7WlDiasyE4utnGrf6FpvFsObxxcLcpJybFtuTMZiP5oB61Q
a4ohoyyjrmCfb/U80aJtJbTxiL+5MP8RtBfGmLXG4yCXdfVU/4dnThdT79bXzjuq
B9uHT8iPeiXsbdA9qeqMUGqJ9J8rHvvLMUqPbFDjBsNrxbq/kglYH/vj6ASMYREr
dyv1hHm5AgMBAAECggEAIsRV/kpGYUY/qZO3eLL5clEUTFCgokFDRWRGdp9k8IA7
U5UsTjdXWzUsXWRR7kKrQeFohxZeTC9KE4mIvEAwgXqoFLEgb4S58vYg7UbLkE2g
PpzuVLtquRThTfBBt2YrCD+hO2hxslCe6YmnG/q8K8ar4h8vDyg30d7deeM7rQFt
HhrgfEMnrlmXB7cfcH4eJoPGUt5yh4uitbCCgA7tz3vu2jb3Pbxz2wdlDUk+IXDH
6N96cXtNuPhKNVdRk+JkCh8SbdZIjRMvZ3xtM0eHXPSTvzVA5lZzMWhy77ODOpE7
GaTLfW9u9uaXBSDhyft+ahxlpr0veSxtOBFs6lDO1QKBgQD4WRYj1y2a5s/5hVXT
Pfd/5fqKOyPGo1Zn1TiTgYhbPPx+apfJfsYpPEMr2NXhC+RaoL/Vq0x6jZp5nL+0
DMRGh7z1h/IAbqrLW7wz4WF1yB8WkbwCmfJAaspwEuhF/R1n8uXOW0bZN31bQ4y8
J0HZLH3NV2Vt77JpY7y0ooTJwwKBgQDb7MzPsWy0mMPl7h2WpRfH/uW4TGkp2XaT
qok+5EZ+8p5U1Mgny1kTnX2TnotlXEOnJGoC2UOrO5GXUby6pDEwAGd7SC7fWehG
egnMdVc2TD5BFTQGpt+KC6N8dHsH+QcXPWHWtjzWXuGAW78Gb8mvwquDHVJQZqeM
9gQ5gHQ60wKBgQDgyBGIAx0eFUesuwiBmJbJxqjMMNci1XhBpvX8XMPEgSCwc15L
XFmTvR23NB3yAceAV/sKNG+WhVCKPlwtZVjJ1dYsDg32YjRot/FSq+6Aos+wp9ua
JyjjMUVlx1dA8eaJzYo/CtLHjLgDwNJDAu1Q2jpLf40owkmjpkiI3oh97QKBgC6R
TKjpw7/V3R0xt1gvqwJxKclFfLsczevkn10OzxKQYxBJYfxzJXBu16lLV+7lg3m/
zya9RIPcgC6PYywOGlA0tbS4CxzGF9Xcf3ionAfmSwRS7go+iXTclAiFTYvZojO8
jpv9SJKH0q3wP1mokAdEbDa+HbDim7XQXgKi/Xl7AoGAdouRMR9APZn5ztmBfhtC
1V37EpwZgL2H2/pry6KZWmYUqNVALKd5OGZXxPMwU/J83Jtz3yjB6R7konm7JZmJ
2pSQ0kd1mB1cR60jXuUeXE8528jfp19SC/NAY5JsiMVywbRggt51YGrZeVXAjpd3
H4kvOnKNMGzsI+bljnoVNDs=
-----END PRIVATE KEY-----
`;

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

    const expired = https.createServer({ key: EXPIRED_KEY, cert: EXPIRED_CERT }, (_req, res) => res.end("old"));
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

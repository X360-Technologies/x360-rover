import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { resetCookieJar, resolveProxy } from "../src/http/client.js";
import { startMockServer } from "./helpers/mock-server.js";
import { generateTlsBundle } from "./helpers/certs.js";

const ctx = {
  vars: {},
  secrets: { values: {}, names: new Set<string>() },
  processEnv: {},
};

describe("http engine", () => {
  const closers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    resetCookieJar();
    while (closers.length) await closers.pop()?.();
  });

  async function mock() {
    const server = await startMockServer();
    closers.push(server.close);
    return server;
  }

  it("sends all auth types and body types", async () => {
    const server = await mock();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-body-"));
    fs.writeFileSync(path.join(dir, "upload.txt"), "hello-file");

    const bearer = await prepareRequest(
      { method: "GET", url: `${server.url}/echo`, auth: { type: "bearer", token: "abc" } },
      ctx,
      {},
      dir,
    );
    expect((await sendPrepared(bearer)).bodyJson).toMatchObject({ headers: { authorization: "Bearer abc" } });

    const basic = await prepareRequest(
      { method: "GET", url: `${server.url}/echo`, auth: { type: "basic", username: "u", password: "p" } },
      ctx,
      {},
      dir,
    );
    const basicRes = await sendPrepared(basic);
    expect(String((basicRes.bodyJson as { headers: Record<string, string> }).headers.authorization)).toMatch(/^Basic /);

    const apikey = await prepareRequest(
      { method: "GET", url: `${server.url}/echo`, auth: { type: "apikey", key: "X-Api-Key", value: "k" } },
      ctx,
      {},
      dir,
    );
    expect((await sendPrepared(apikey)).bodyJson).toMatchObject({ headers: { "x-api-key": "k" } });

    const json = await prepareRequest(
      { method: "POST", url: `${server.url}/echo`, body: { type: "json", json: '{"a":1}' } },
      ctx,
      {},
      dir,
    );
    expect((await sendPrepared(json)).bodyJson).toMatchObject({ body: '{"a":1}' });

    const form = await prepareRequest(
      { method: "POST", url: `${server.url}/echo`, body: { type: "form", form: [{ name: "q", value: "one two" }] } },
      ctx,
      {},
      dir,
    );
    expect((await sendPrepared(form)).bodyJson).toMatchObject({ body: "q=one+two" });

    const raw = await prepareRequest(
      { method: "POST", url: `${server.url}/echo`, body: { type: "raw", raw: "plain", rawContentType: "text/plain" } },
      ctx,
      {},
      dir,
    );
    expect((await sendPrepared(raw)).bodyJson).toMatchObject({ body: "plain" });

    const gql = await prepareRequest(
      {
        method: "POST",
        url: `${server.url}/echo`,
        body: { type: "graphql", graphql: { query: "{ ping }", variables: '{"x":1}' } },
      },
      ctx,
      {},
      dir,
    );
    expect(String((await sendPrepared(gql)).bodyJson && (await sendPrepared(gql)).bodyText)).toContain("ping");

    const multi = await prepareRequest(
      {
        method: "POST",
        url: `${server.url}/echo`,
        body: {
          type: "multipart",
          multipart: [
            { name: "field", value: "v" },
            { name: "file", type: "file", src: "upload.txt" },
          ],
        },
      },
      ctx,
      {},
      dir,
    );
    const multiRes = await sendPrepared(multi);
    expect(multiRes.bodyText).toContain("hello-file");
  });

  it("handles gzip, brotli, binary, empty 204, redirects, cookies, unicode, and huge headers", async () => {
    const server = await mock();
    expect(((await sendPrepared(await prep(`${server.url}/gzip`))).bodyJson as { encoding: string }).encoding).toBe("gzip");
    expect(((await sendPrepared(await prep(`${server.url}/br`))).bodyJson as { encoding: string }).encoding).toBe("br");
    const binary = await sendPrepared(await prep(`${server.url}/binary`));
    expect(binary.binary).toBe(true);
    expect(binary.sizeBytes).toBe(6);
    const empty = await sendPrepared(await prep(`${server.url}/empty204`));
    expect(empty.status).toBe(204);
    expect(empty.bodyText).toBe("");
    const redirected = await sendPrepared(await prep(`${server.url}/redirect`));
    expect(redirected.redirected).toBe(true);
    expect(redirected.status).toBe(200);
    const noFollow = await sendPrepared(await prep(`${server.url}/redirect`), { followRedirects: false });
    expect(noFollow.status).toBe(302);
    await expect(sendPrepared(await prep(`${server.url}/redirect-loop`), { maxRedirects: 2 })).rejects.toThrow(/max redirects/);
    await sendPrepared(await prep(`${server.url}/cookie`));
    const echoed = await sendPrepared(await prep(`${server.url}/echo`));
    expect(String((echoed.bodyJson as { headers: Record<string, string> }).headers.cookie)).toContain("session=abc123");
    const unicode = await prepareRequest(
      { method: "GET", url: `${server.url}/echo`, params: [{ name: "q", value: "café 東京" }], headers: [{ name: "X-Note", value: "naïve" }] },
      ctx,
      {},
      ".",
    );
    const uniRes = await sendPrepared(unicode);
    expect(uniRes.url).toContain("caf");
    const huge = await sendPrepared(await prep(`${server.url}/huge-headers`));
    expect(huge.headers["x-huge"]?.length).toBe(8000);
  });

  it("times out, reports DNS failure, and connection refused", async () => {
    const server = await mock();
    await expect(sendPrepared({ ...(await prep(`${server.url}/slow?ms=400`)), timeoutMs: 50 })).rejects.toThrow(/timed out/);
    await expect(sendPrepared(await prep("http://no-such-host.invalid/"))).rejects.toThrow(/DNS|ENOTFOUND|fetch failed/i);
    await expect(sendPrepared(await prep("http://127.0.0.1:1/"))).rejects.toThrow(/refused|ECONNREFUSED|fetch failed/i);
  });

  it("handles TLS errors, insecure mode, custom CA, and mTLS", async () => {
    const certs = generateTlsBundle();
    const server = await startMockServer({
      tls: {
        key: fs.readFileSync(certs.serverKey),
        cert: fs.readFileSync(certs.serverCert),
        ca: fs.readFileSync(certs.caCert),
        requestCert: true,
      },
    });
    closers.push(server.close);
    await expect(sendPrepared(await prep(`${server.url}/echo`))).rejects.toThrow(/TLS|certificate|unable|fetch failed|alert/i);
    await expect(sendPrepared(await prep(`${server.url}/echo`), { tls: { insecure: true } })).rejects.toThrow();
    const mtls = await sendPrepared(await prep(`${server.url}/echo`), {
      tls: { caFile: certs.caCert, certFile: certs.clientCert, keyFile: certs.clientKey },
    });
    expect(mtls.status).toBe(200);
  });

  it("resolves proxy settings and NO_PROXY", () => {
    expect(resolveProxy("http://example.test", { proxyUrl: "http://proxy:8080" })).toBe("http://proxy:8080");
    expect(resolveProxy("http://localhost", { proxyUrl: "http://proxy:8080", noProxy: "localhost" })).toBeUndefined();
  });

  async function prep(url: string) {
    return prepareRequest({ method: "GET", url }, ctx, {}, ".");
  }
});

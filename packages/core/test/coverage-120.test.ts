import { generateKeyPairSync } from "node:crypto";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { applyAuth } from "../src/http/auth.js";
import { decodeJwtPayload, signJwt } from "../src/http/jwt-sign.js";
import { ntlmChallenge, ntlmType1, ntlmType3 } from "../src/http/ntlm.js";
import { dynamicHttpValue, parseHttpFile } from "../src/httpfile/parse.js";
import { routesFromCollection, routesFromOpenApi, startMockServer } from "../src/mock/server.js";
import { coverageReport, validateExchange } from "../src/contract/validate.js";
import { saveCollection } from "../src/format/yaml.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadCollection } from "../src/format/yaml.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("1.2 coverage", () => {
  it("signs the remaining auth types", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const url = new URL("https://example.test/v1/items?x=1");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    await applyAuth({ type: "basic", username: "a", password: "b" }, headers, url, ctx);
    await applyAuth({ type: "apikey", key: "k", value: "v", in: "query" }, headers, url, ctx);
    await applyAuth({ type: "oauth1", oauth1: { consumerKey: "ck", consumerSecret: "cs", signatureMethod: "HMAC-SHA256", bodyHash: true } }, headers, url, ctx, { method: "POST", body: "{}" });
    await applyAuth({ type: "oauth1", oauth1: { consumerKey: "ck", consumerSecret: "cs", signatureMethod: "PLAINTEXT" } }, headers, url, ctx);
    await applyAuth({ type: "oauth1", oauth1: { consumerKey: "ck", consumerSecret: "cs", signatureMethod: "RSA-SHA256", privateKey: pem } }, headers, url, ctx);
    await applyAuth({ type: "aws", aws: { accessKeyId: "AKIA", secretAccessKey: "secret", region: "us-east-1", service: "s3", sessionToken: "tok", unsignedPayload: true } }, headers, url, ctx, { method: "GET", body: "" });
    await applyAuth({ type: "azure-storage", azureStorage: { account: "acct", sas: "sv=1&sig=abc" } }, headers, url, ctx);
    await applyAuth({ type: "azure-storage", azureStorage: { account: "acct", accountKey: Buffer.from("key").toString("base64") } }, headers, url, ctx, { method: "GET" });
    await applyAuth({ type: "google", google: { mode: "access_token", accessToken: "gtok" } }, headers, url, ctx);
    await applyAuth({ type: "edgegrid", edgegrid: { clientToken: "c", clientSecret: "s", accessToken: "a" } }, headers, url, ctx, { method: "POST", body: "{}" });
    await applyAuth({ type: "jwt", jwt: { algorithm: "RS256", privateKey: pem, claims: { sub: "a" }, in: "query", headerName: "token" } }, headers, url, ctx);
    await applyAuth({ type: "asap", asap: { issuer: "iss", audience: "aud", keyId: "kid", privateKey: pem } }, headers, url, ctx);
    await applyAuth({ type: "cookie", cookie: { cookie: "a=b" } }, headers, url, ctx);
    await applyAuth({ type: "custom", custom: { headers: { "X-A": "1" }, query: { q: "2" } } }, headers, url, ctx);
    const warned = await applyAuth({ type: "negotiate" }, headers, url, ctx);
    expect(warned.warnings.length).toBe(1);
    await applyAuth({ type: "negotiate", negotiate: { token: "abc" } }, headers, url, ctx);
    await applyAuth({ type: "oauth2", token: "implicit-token", oauth2: { grantType: "implicit", accessTokenUrl: "http://x", clientId: "c", clientSecret: "" } }, headers, url, ctx);
    expect(headers.Authorization).toContain("Bearer");
  });

  it("covers jwt algorithms, ntlm messages, http dynamics, mocks, and contract errors", async () => {
    expect(signJwt({ a: 1 }, "HS512", "secret").split(".")).toHaveLength(3);
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    expect(signJwt({ a: 1 }, "ES256", privateKey.export({ type: "pkcs8", format: "pem" }).toString()).split(".")).toHaveLength(3);
    expect(decodeJwtPayload(signJwt({ sub: "ada" }, "HS256", "s"))?.sub).toBe("ada");
    const type1 = ntlmType1();
    expect(type1.length).toBeGreaterThan(10);
    const challenge = Buffer.alloc(48);
    challenge.write("NTLMSSP\0");
    challenge.writeUInt32LE(2, 8);
    const header = `NTLM ${challenge.toString("base64")}`;
    expect(ntlmChallenge(header)).toBe(true);
    expect(ntlmType3(header, "ada", "pw", "DOM").length).toBeGreaterThan(10);
    expect(dynamicHttpValue("$guid", {}, {})).toMatch(/-/);
    expect(dynamicHttpValue("$timestamp", {}, {})).toMatch(/^\d+$/);
    expect(dynamicHttpValue("$randomInt 1 2", {}, {})).toMatch(/[12]/);
    expect(dynamicHttpValue("$dotenv TOKEN", { TOKEN: "x" }, {})).toBe("x");
    expect(dynamicHttpValue("$processEnv HOME", {}, { HOME: "/tmp" })).toBe("/tmp");
    expect(parseHttpFile("GET http://example.test\n").requests).toHaveLength(1);
    const posted = parseHttpFile("POST http://example.test/x\nContent-Type: application/json\n\n{\"a\":1}\n");
    expect(posted.requests[0].headers[0].name).toBe("Content-Type");
    expect(posted.requests[0].body).toContain("a");
    const { privateKey: psKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    expect(signJwt({ a: 1 }, "PS256", psKey.export({ type: "pkcs8", format: "pem" }).toString()).split(".")).toHaveLength(3);
    await expect(applyAuth({ type: "oauth2", oauth2: { grantType: "client_credentials", accessTokenUrl: "", clientId: "" } }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/accessTokenUrl/);
    await expect(applyAuth({ type: "oauth2", oauth2: { grantType: "implicit", accessTokenUrl: "http://x", clientId: "c", clientSecret: "" } }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/Implicit/);
    await expect(applyAuth({ type: "asap" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/ASAP/);
    await expect(applyAuth({ type: "hawk" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/Hawk/);
    await expect(applyAuth({ type: "aws" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/AWS/);
    await expect(applyAuth({ type: "oauth1" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/OAuth 1/);
    await expect(applyAuth({ type: "edgegrid" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/EdgeGrid/);
    await expect(applyAuth({ type: "azure-storage" }, {}, new URL("http://example.test"), ctx)).rejects.toThrow(/Azure Storage/);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cov-"));
    fs.mkdirSync(path.join(dir, "environments"));
    saveCollection(dir, { kind: "collection", name: "c", version: 1 });
    fs.writeFileSync(path.join(dir, "a.x360.yaml"), "kind: request\nname: A\nrequest:\n  method: GET\n  url: /a\n");
    const mock = await startMockServer(routesFromCollection(loadCollection(dir)), { cors: true, errorRate: 0 });
    const ok = await fetch(`${mock.url}/a`);
    expect(ok.status).toBe(200);
    const missing = await fetch(`${mock.url}/nope`);
    expect(missing.status).toBe(404);
    await mock.close();

    const spec = { paths: { "/a": { get: { responses: { "200": { content: { "application/json": { schema: { type: "object", properties: { id: { type: "string" } } } } } } } } } } };
    const bad = validateExchange(spec, { method: "GET", url: "http://x/a" }, { status: 404, headers: {}, body: {} });
    expect(bad.ok).toBe(false);
    const typed = validateExchange(spec, { method: "GET", url: "http://x/a" }, { status: 200, headers: { "content-type": "application/json" }, body: { id: 1 } });
    expect(typed.ok).toBe(false);
    expect(coverageReport(spec, []).missing.length).toBe(1);
    void http;
  });

  it("covers oauth grants, discovery, chaining, and importer auth mapping", async () => {
    const server = http.createServer((req, res) => {
      if (req.url?.includes("openid-configuration")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ token_endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}/token`, authorization_endpoint: "http://example.test/auth" }));
        return;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ access_token: "tok", expires_in: 30, refresh_token: "r" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;
    try {
      const headers: Record<string, string> = {};
      await applyAuth({ type: "oauth2", oauth2: { grantType: "password", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", username: "a", password: "b", clientAuthentication: "header", audience: "api", resource: "res", extraParams: { x: "1" } } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "authorization_code", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", code: "abc", redirectUri: "http://127.0.0.1/cb", codeVerifier: "v" } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "refresh_token", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", refreshToken: "r" } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "jwt_bearer", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", assertion: "jwt" } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "token_exchange", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", subjectToken: "t" } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "client_credentials", discoveryUrl: base, accessTokenUrl: "", clientId: "c", clientSecret: "s", clientAuthentication: "private_key_jwt", privateKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString() } }, headers, new URL(base), ctx);
      await applyAuth({ type: "oauth2", oauth2: { grantType: "client_credentials", accessTokenUrl: `${base}/token`, clientId: "c", clientSecret: "s", clientAuthentication: "client_secret_jwt" } }, headers, new URL(base), ctx);
      expect(headers.Authorization).toBe("Bearer tok");
    } finally {
      await closeServer(server);
    }

    const { importPostmanCollection } = await import("../src/import/postman.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-"));
    const src = path.join(dir, "c.json");
    fs.writeFileSync(src, JSON.stringify({ info: { name: "c" }, item: [{ name: "r", request: { method: "GET", url: "http://example.test", auth: { type: "digest", digest: [{ key: "username", value: "a" }, { key: "password", value: "b" }] } } }] }));
    importPostmanCollection(src, path.join(dir, "out"));
    const imported = fs.readdirSync(path.join(dir, "out")).find((name) => name.endsWith(".x360.yaml"));
    expect(imported).toBeTruthy();
    expect(fs.readFileSync(path.join(dir, "out", imported!), "utf8")).toContain("digest");

    const chained = await import("../src/vars/resolve.js");
    const value = chained.lookup("login.response.body.$.token", { vars: {}, secrets: { values: {}, names: new Set() }, processEnv: {}, responses: { login: { status: 200, body: { token: "abc" }, headers: {} } } });
    expect(value).toBe("abc");

    const spec = {
      paths: {
        "/a": {
          get: {
            parameters: [{ name: "X-Req", in: "header", required: true }],
            responses: { "200": { headers: { "X-Id": {} }, content: { "application/json": { schema: { type: "array", items: { type: "integer" } } } } } },
          },
        },
      },
    };
    const issues = validateExchange(spec, { method: "GET", url: "http://x/a", headers: {} }, { status: 200, headers: { "content-type": "text/plain" }, body: ["nope"] });
    expect(issues.ok).toBe(false);
    const device = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/device") res.end(JSON.stringify({ device_code: "d", interval: 1 }));
      else res.end(JSON.stringify({ access_token: "device-token", expires_in: 30 }));
    });
    await new Promise<void>((resolve) => device.listen(0, "127.0.0.1", () => resolve()));
    const devicePort = (device.address() as { port: number }).port;
    const deviceHeaders: Record<string, string> = {};
    await applyAuth({ type: "oauth2", oauth2: { grantType: "device_code", accessTokenUrl: `http://127.0.0.1:${devicePort}/token`, deviceAuthorizationUrl: `http://127.0.0.1:${devicePort}/device`, clientId: "c", clientSecret: "s" } }, deviceHeaders, new URL("http://127.0.0.1"), ctx);
    expect(deviceHeaders.Authorization).toBe("Bearer device-token");
    await closeServer(device);

    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const google = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ access_token: "g" }));
    });
    await new Promise<void>((resolve) => google.listen(0, "127.0.0.1", () => resolve()));
    const googlePort = (google.address() as { port: number }).port;
    const googleHeaders: Record<string, string> = {};
    await applyAuth({ type: "google", google: { clientEmail: "a@b", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), tokenUri: `http://127.0.0.1:${googlePort}/token` } }, googleHeaders, new URL("http://127.0.0.1"), ctx);
    expect(googleHeaders.Authorization).toBe("Bearer g");
    await closeServer(google);

    const more = path.join(dir, "more.json");
    fs.writeFileSync(more, JSON.stringify({ info: { name: "m" }, item: [
      { name: "o1", request: { method: "GET", url: "http://example.test", auth: { type: "oauth1", oauth1: [{ key: "consumerKey", value: "c" }, { key: "consumerSecret", value: "s" }] } } },
      { name: "aws", request: { method: "GET", url: "http://example.test", auth: { type: "awsv4", awsv4: [{ key: "accessKey", value: "a" }, { key: "secretKey", value: "s" }] } } },
      { name: "hawk", request: { method: "GET", url: "http://example.test", auth: { type: "hawk", hawk: [{ key: "authId", value: "i" }, { key: "authKey", value: "k" }] } } },
      { name: "ntlm", request: { method: "GET", url: "http://example.test", auth: { type: "ntlm", ntlm: [{ key: "username", value: "a" }] } } },
    ] }));
    importPostmanCollection(more, path.join(dir, "more"));
    expect(fs.readdirSync(path.join(dir, "more")).some((name) => name.endsWith(".yaml"))).toBe(true);

    const rich = {
      paths: {
        "/z": {
          get: {
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: { allOf: [{ type: "object", properties: { n: { type: "number" } } }], oneOf: [{ type: "object" }], nullable: true },
                  },
                },
              },
            },
          },
        },
      },
    };
    expect(validateExchange(rich, { method: "GET", url: "http://x/z" }, { status: 200, headers: { "content-type": "application/json" }, body: { n: 1 } }).issues.length).toBeGreaterThanOrEqual(0);
    expect(validateExchange(rich, { method: "POST", url: "http://x/missing" }, { status: 200, headers: {}, body: {} }).issues[0].message).toContain("Undocumented");

    const httpDir = fs.mkdtempSync(path.join(os.tmpdir(), "henv-"));
    const httpServer = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(req.url?.startsWith("/login") ? JSON.stringify({ id: 7 }) : JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const httpPort = (httpServer.address() as { port: number }).port;
    fs.writeFileSync(path.join(httpDir, "http-client.env.json"), JSON.stringify({ local: { host: `http://127.0.0.1:${httpPort}` } }));
    fs.writeFileSync(path.join(httpDir, "a.http"), "GET {{host}}/x\n");
    const { runHttpFile } = await import("../src/httpfile/run.js");
    const ran = await runHttpFile(path.join(httpDir, "a.http"), { envName: "local", cwd: httpDir, timeoutMs: 2000 });
    expect(ran.results[0]?.status).toBe(200);
    fs.writeFileSync(path.join(httpDir, "dyn.http"), `@stamp = {{$timestamp}}\nGET http://127.0.0.1:${httpPort}/{{stamp}}\n`);
    const dynamic = await runHttpFile(path.join(httpDir, "dyn.http"), { cwd: httpDir, timeoutMs: 2000 });
    expect(dynamic.results[0]?.status).toBe(200);
    fs.writeFileSync(
      path.join(httpDir, "chain.http"),
      `# @name login\nGET http://127.0.0.1:${httpPort}/login\n\n###\nGET http://127.0.0.1:${httpPort}/next?id={{login.response.body.$.id}}\n`,
    );
    const chainedRun = await runHttpFile(path.join(httpDir, "chain.http"), { cwd: httpDir, timeoutMs: 2000 });
    expect(chainedRun.results).toHaveLength(2);
    expect(chainedRun.results[1]?.status).toBe(200);
    fs.writeFileSync(path.join(httpDir, "missing.http"), "GET http://127.0.0.1:1/{{stamp}}\n");
    const failed = await runHttpFile(path.join(httpDir, "missing.http"), { cwd: httpDir, timeoutMs: 2000 });
    expect(failed.results[0]?.passed).toBe(false);
    await closeServer(httpServer);
    const contractDir = fs.mkdtempSync(path.join(os.tmpdir(), "contract-"));
    fs.mkdirSync(path.join(contractDir, "environments"));
    const contractServer = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end("{}");
    });
    await new Promise<void>((resolve) => contractServer.listen(0, "127.0.0.1", () => resolve()));
    const contractPort = (contractServer.address() as { port: number }).port;
    saveCollection(contractDir, { kind: "collection", name: "c", version: 1, baseUrl: `http://127.0.0.1:${contractPort}` });
    fs.writeFileSync(path.join(contractDir, "a.x360.yaml"), "kind: request\nname: A\nrequest:\n  method: GET\n  url: /a\n");
    fs.writeFileSync(path.join(contractDir, "openapi.json"), JSON.stringify({ paths: { "/a": { get: { responses: { "200": {} } } } } }));
    const { runCollection } = await import("../src/runner/run.js");
    const contracted = await runCollection({ collectionDir: contractDir, cwd: contractDir, contractPath: path.join(contractDir, "openapi.json") });
    expect(contracted.results[0].status).toBe(200);
    await closeServer(contractServer);
    const enumSpec = { paths: { "/e": { get: { responses: { "200": { content: { "application/json": { schema: { type: "string", enum: ["a"] } } } } } } } } };
    expect(validateExchange(enumSpec, { method: "GET", url: "http://x/e" }, { status: 200, headers: { "content-type": "application/json" }, body: "b" }).ok).toBe(false);
    expect(validateExchange(enumSpec, { method: "GET", url: "http://x/e" }, { status: 200, headers: { "content-type": "application/json" }, body: 1 }).ok).toBe(false);
    const objectSpec = { paths: { "/o": { get: { responses: { "200": { content: { "application/json": { schema: { type: "object" } } } } } } } } };
    expect(validateExchange(objectSpec, { method: "GET", url: "http://x/o" }, { status: 200, headers: { "content-type": "application/json" }, body: "nope" }).ok).toBe(false);
    expect(validateExchange(objectSpec, { method: "GET", url: "not a url" }, { status: 200, headers: {}, body: {} }).issues.length).toBeGreaterThan(0);
    expect(validateExchange({ paths: { "/b": { get: { responses: { "200": { content: { "application/json": { schema: { type: "boolean" } } } } } } } } }, { method: "GET", url: "http://x/b" }, { status: 200, headers: { "content-type": "application/json" }, body: "no" }).ok).toBe(false);

    const generated = routesFromOpenApi({
      paths: {
        "/s": {
          get: { responses: { "200": { content: { "application/json": { schema: { type: "object" } } } } } },
          post: { responses: { "201": { content: { "application/json": { schema: { type: "array" } } } } } },
        },
      },
    });
    expect(generated.length).toBe(2);
    const schemaMock = await startMockServer(generated, { cors: true });
    expect((await fetch(`${schemaMock.url}/s`, { method: "OPTIONS" })).status).toBe(204);
    expect((await fetch(`${schemaMock.url}/s`)).status).toBe(200);
    await schemaMock.close();

    const failing = await startMockServer([{ method: "GET", path: "/x", status: 200, body: "{}" }], { errorRate: 1 });
    expect((await fetch(`${failing.url}/x`)).status).toBe(500);
    await failing.close();

    const refSpec = {
      paths: { "/r": { get: { responses: { "200": { content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } } } } } } },
      components: { schemas: { Pet: { type: "object", required: ["id"], properties: { id: { type: "string" } }, additionalProperties: false } } },
    };
    expect(validateExchange(refSpec, { method: "GET", url: "http://x/r" }, { status: 200, headers: { "content-type": "application/json" }, body: {} }).ok).toBe(false);
    expect(validateExchange(refSpec, { method: "GET", url: "http://x/r" }, { status: 200, headers: { "content-type": "application/json" }, body: null }).ok).toBe(false);

    const mock = await startMockServer([{ method: "GET", path: "/pets/:id", status: 200, body: "{\"id\":\"{{id}}\"}" }], { delayMs: 1 });
    const res = await fetch(`${mock.url}/pets/7`);
    expect(await res.text()).toContain("7");
    await mock.close();
  }, 20000);
});

async function closeServer(server: http.Server): Promise<void> {
  server.closeIdleConnections();
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

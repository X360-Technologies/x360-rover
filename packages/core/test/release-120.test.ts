import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  coverageReport,
  httpFileToRequests,
  parseHttpFile,
  requestsToHttpFile,
  routesFromOpenApi,
  runCollection,
  runHttpFile,
  runScript,
  saveCollection,
  startMockServer,
  validateExchange,
} from "../src/index.js";
import { applyAuth, clearOAuthCache, obtainOAuthToken } from "../src/http/auth.js";
import { buildDigestHeader } from "../src/http/digest.js";
import { signJwt } from "../src/http/jwt-sign.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

async function listen(handler: http.RequestListener): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))) };
}

describe("1.2 auth, http files, mocks, and contracts", () => {
  it("signs digest sha-512-256 and auth-int", () => {
    const header = buildDigestHeader('Digest realm="r", nonce="n", algorithm=SHA-512-256, qop="auth-int"', "POST", "http://example.test/x", "ada", "pw", "body");
    expect(header).toContain("algorithm=SHA-512-256");
    expect(header).toContain("qop=auth-int");
  });

  it("applies bearer, api key cookie, hawk, jwt, and oauth1 against a local server", async () => {
    const seen: string[] = [];
    const server = await listen((req, res) => {
      seen.push(String(req.headers.authorization || req.headers.cookie || ""));
      res.end("ok");
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-auth-"));
    saveCollection(dir, { kind: "collection", name: "auth", version: 1, baseUrl: server.url });
    const write = (name: string, auth: unknown) => {
      fs.writeFileSync(path.join(dir, `${name}.x360.yaml`), `kind: request\nname: ${name}\nrequest:\n  method: GET\n  url: /${name}\n  auth: ${JSON.stringify(auth)}\n`);
    };
    write("bearer", { type: "bearer", token: "tok-1234567890" });
    write("cookie", { type: "apikey", key: "sid", value: "abc", in: "cookie" });
    write("hawk", { type: "hawk", hawk: { id: "id", key: "key" } });
    write("jwt", { type: "jwt", jwt: { algorithm: "HS256", secret: "secret", claims: { sub: "ada" } } });
    write("oauth1", { type: "oauth1", oauth1: { consumerKey: "ck", consumerSecret: "cs", signatureMethod: "HMAC-SHA1" } });
    try {
      const summary = await runCollection({ collectionDir: dir, cwd: dir });
      expect(summary.failed).toBe(0);
      expect(seen.some((item) => item.startsWith("Bearer "))).toBe(true);
      expect(seen.some((item) => item.startsWith("Hawk "))).toBe(true);
      expect(seen.some((item) => item.startsWith("OAuth "))).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("exchanges oauth2 client credentials and caches the token", async () => {
    clearOAuthCache();
    let calls = 0;
    const server = await listen((req, res) => {
      calls += 1;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ access_token: "abc", expires_in: 3600, id_token: signJwt({ sub: "ada" }, "HS256", "secret") }));
    });
    try {
      const headers: Record<string, string> = {};
      const auth = { type: "oauth2" as const, oauth2: { grantType: "client_credentials" as const, accessTokenUrl: `${server.url}/token`, clientId: "id", clientSecret: "secret" } };
      await applyAuth(auth, headers, new URL(server.url), ctx);
      await applyAuth(auth, headers, new URL(server.url), ctx);
      const status = await obtainOAuthToken(auth, ctx);
      expect(status).toEqual({ obtained: true });
      expect(JSON.stringify(status)).not.toContain("abc");
      expect(headers.Authorization).toBe("Bearer abc");
      expect(calls).toBe(1);
    } finally {
      await server.close();
    }
  });

  it("signs an RS256 jwt", () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const token = signJwt({ sub: "ada" }, "RS256", privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    expect(token.split(".")).toHaveLength(3);
  });

  it("parses and runs a REST Client file with variables and a handler", async () => {
    const server = await listen((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ token: "xyz" }));
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-httpfile-"));
    const file = path.join(dir, "sample.http");
    fs.writeFileSync(file, `@host = ${server.url}\n\n### Login\n# @name login\nGET {{host}}/login\n\n> {%\nclient.test("ok", function () {});\n%}\n`);
    try {
      const parsed = parseHttpFile(fs.readFileSync(file, "utf8"));
      expect(parsed.requests[0].name).toBe("login");
      const round = requestsToHttpFile(httpFileToRequests(parsed), parsed.variables);
      expect(round).toContain("GET");
      const summary = await runHttpFile(file, { cwd: dir });
      expect(summary.results[0].status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("runs pm and bru scripts", async () => {
    const logs: string[] = [];
    const tests: Array<{ name: string; passed: boolean }> = [];
    const vars: Record<string, string> = {};
    await runScript(`
      pm.environment.set("token", "abc");
      bru.setVar("user", "ada");
      pm.test("vars", function () { pm.expect(pm.environment.get("token")).to.equal("abc"); });
      test("bru", function () { expect(bru.getVar("user")).to.equal("ada"); });
      pm.sendRequest("https://example.test");
    `, {
      req: { getUrl: () => "", setUrl() {}, getMethod: () => "GET", setMethod() {}, getHeader: () => undefined, setHeader() {}, getBody: () => undefined, setBody() {} },
      vars,
      logs,
      tests,
    });
    expect(vars.token).toBe("abc");
    expect(vars.user).toBe("ada");
    expect(tests.every((item) => item.passed)).toBe(true);
    expect(logs.join("\n")).toContain("pm.sendRequest");
  });

  it("serves an OpenAPI mock and validates the contract", async () => {
    const spec = {
      openapi: "3.0.0",
      paths: {
        "/pets/{id}": {
          get: {
            operationId: "getPet",
            responses: {
              "200": {
                content: { "application/json": { schema: { type: "object", required: ["id"], properties: { id: { type: "integer" } }, additionalProperties: false } } },
              },
            },
          },
        },
      },
    };
    const mock = await startMockServer(routesFromOpenApi({
      paths: { "/pets/{id}": { get: { responses: { "200": { content: { "application/json": { example: { id: 1 } } } } } } } },
    }));
    try {
      const res = await fetch(`${mock.url}/pets/1`);
      const body = await res.json();
      const checked = validateExchange(spec, { method: "GET", url: `${mock.url}/pets/1` }, { status: res.status, headers: { "content-type": "application/json" }, body });
      expect(checked.ok).toBe(true);
      const drift = validateExchange(spec, { method: "GET", url: `${mock.url}/pets/1` }, { status: 200, headers: { "content-type": "application/json" }, body: { id: 1, extra: true } });
      expect(drift.issues.some((issue) => issue.message.includes("not documented"))).toBe(true);
      const coverage = coverageReport(spec, [{ method: "GET", url: `${mock.url}/pets/1`, status: 200 }]);
      expect(coverage.missing).toEqual([]);
    } finally {
      await mock.close();
    }
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expect as xexpect } from "../src/assert/expect.js";
import { applyAuth, clearOAuthCache } from "../src/http/auth.js";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { resetCookieJar, resolveProxy } from "../src/http/client.js";
import { findCollections, loadCollection, saveCollection, saveEnvironment, saveRequest } from "../src/format/yaml.js";
import { importBruno } from "../src/import/bruno.js";
import { importPostmanCollection, importPostmanEnvironment } from "../src/import/postman.js";
import { importOpenApi } from "../src/import/openapi.js";
import { requestFromCurl } from "../src/import/curl.js";
import { writeReports, renderJUnit } from "../src/reporters/index.js";
import { runCollection } from "../src/runner/run.js";
import { createRequestFacade, createResponseFacade, runScript } from "../src/script/sandbox.js";
import { toCurl } from "../src/snippet/curl.js";
import { getByJsonPath } from "../src/vars/jsonpath.js";
import { interpolate, lookup, maskSecrets } from "../src/vars/resolve.js";
import { loadDotenvFiles } from "../src/vars/dotenv.js";
import { generateTlsBundle } from "./helpers/certs.js";
import { startHttp2Server, startMockServer, startProxyServer } from "./helpers/mock-server.js";

const ctx = { vars: { host: "example.test" }, secrets: { values: {}, names: new Set<string>() }, processEnv: { TOKEN: "abc" } };

describe("coverage gaps and remaining edge cases", () => {
  const closers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    resetCookieJar();
    clearOAuthCache();
    while (closers.length) await closers.pop()?.();
  });

  it("covers assertion helpers, jsonpath errors, dotenv files, and lookup branches", () => {
    expect(() => xexpect("ab").to.include("z")).toThrow(/include/);
    expect(() => xexpect([1]).to.include(9)).toThrow(/include/);
    expect(() => xexpect(1).to.include(1)).toThrow(/include/);
    expect(xexpect(true).to.be.ok).toBe(true);
    expect(() => xexpect(0).to.be.ok).toThrow(/ok/);
    xexpect("x").to.be.a("string");
    expect(() => xexpect(1).to.be.a("string")).toThrow(/string/);
    xexpect({ a: 1 }).to.have.property("a", 1);
    expect(() => xexpect({}).to.have.property("a")).toThrow(/property/);
    expect(() => xexpect({ a: 1 }).to.have.property("a", 2)).toThrow(/equal/);
    expect(() => xexpect({ status: 500 }).to.have.status(200)).toThrow(/status/);
    expect(() => getByJsonPath({}, "not-a-path")).toThrow(/Unsupported/);
    expect(getByJsonPath({ a: 1 }, "$")).toEqual({ a: 1 });
    expect(getByJsonPath(null, "$.a")).toBeUndefined();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dotenv-"));
    const file = path.join(dir, ".env");
    fs.writeFileSync(file, "FROM_FILE=yes\n");
    expect(loadDotenvFiles([file, path.join(dir, "missing")]).FROM_FILE).toBe("yes");
    expect(lookup("TOKEN", ctx)).toBe("abc");
    expect(lookup("secret:TOKEN", ctx)).toBe("abc");
    expect(interpolate("{{process.env.TOKEN}}", ctx)).toBe("abc");
    expect(maskSecrets("", ["x"])).toBe("");
  });

  it("covers auth query api key, oauth header auth, and oauth failures", async () => {
    const server = await startMockServer();
    closers.push(server.close);
    const url = new URL(`${server.url}/echo`);
    const headers: Record<string, string> = {};
    await applyAuth({ type: "apikey", key: "api_key", value: "k", in: "query" }, headers, url, ctx);
    expect(url.searchParams.get("api_key")).toBe("k");
    await expect(
      applyAuth({ type: "oauth2", oauth2: { accessTokenUrl: "", clientId: "" } }, headers, url, ctx),
    ).rejects.toThrow(/OAuth2/);

    const oauth = await startMockServer({
      handler: (req, res) => {
        if (req.url === "/token") {
          res.statusCode = 401;
          res.end("nope");
          return;
        }
        res.end("ok");
      },
    });
    closers.push(oauth.close);
    await expect(
      prepareRequest(
        {
          method: "GET",
          url: `${oauth.url}/me`,
          auth: {
            type: "oauth2",
            oauth2: {
              accessTokenUrl: `${oauth.url}/token`,
              clientId: "id",
              clientSecret: "s",
              clientAuthentication: "header",
              scope: "read",
            },
          },
        },
        ctx,
        {},
        ".",
      ),
    ).rejects.toThrow(/OAuth2 token request failed/);
  });

  it("covers 304, latin1, streamed responses, retries, parallel, folder filters, and precedence", async () => {
    const server = await startMockServer();
    closers.push(server.close);
    const notModified = await sendPrepared(await prepareRequest({ method: "GET", url: `${server.url}/not-modified` }, ctx, {}, "."));
    expect(notModified.status).toBe(304);
    const latin = await sendPrepared(await prepareRequest({ method: "GET", url: `${server.url}/latin1` }, ctx, {}, "."));
    expect(latin.sizeBytes).toBe(3);
    const streamed = await sendPrepared(await prepareRequest({ method: "GET", url: `${server.url}/stream` }, ctx, {}, "."));
    expect(streamed.bodyText).toBe("part-1-part-2");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-prec-"));
    saveCollection(dir, {
      kind: "collection",
      name: "Prec",
      version: 1,
      baseUrl: server.url,
      variables: { who: "collection", token: "collection-token" },
    });
    saveEnvironment(dir, { kind: "environment", name: "local", variables: { who: "env" }, secrets: ["API_TOKEN"] });
    fs.mkdirSync(path.join(dir, "posts"));
    saveRequest(path.join(dir, "posts", "one.x360.yaml"), {
      kind: "request",
      name: "One",
      seq: 1,
      tags: ["smoke"],
      request: { method: "GET", url: "/echo?who={{who}}&token={{token}}" },
      tests: [{ name: "ok", expression: "res.status === 200" }],
      extract: [{ name: "token", from: "status" }],
    });
    saveRequest(path.join(dir, "posts", "two.x360.yaml"), {
      kind: "request",
      name: "Two",
      seq: 2,
      enabled: false,
      request: { method: "GET", url: "/echo" },
    });
    const summary = await runCollection({
      collectionDir: dir,
      envName: "local",
      envVars: { who: "override" },
      folderFilter: "posts",
      tags: ["smoke"],
      retry: 1,
      parallel: 2,
      delayMs: 1,
      cwd: dir,
    });
    expect(summary.passed).toBe(1);
    expect(summary.results[0].url).toContain("who=override");
  });

  it("covers insecure TLS, custom CA, HTTP/2, and proxy forwarding", async () => {
    const certs = generateTlsBundle();
    const tlsServer = await startMockServer({
      tls: { key: fs.readFileSync(certs.serverKey), cert: fs.readFileSync(certs.serverCert) },
    });
    closers.push(tlsServer.close);
    await expect(sendPrepared(await prepareRequest({ method: "GET", url: `${tlsServer.url}/echo` }, ctx, {}, "."))).rejects.toThrow();
    const insecure = await sendPrepared(await prepareRequest({ method: "GET", url: `${tlsServer.url}/echo` }, ctx, {}, "."), {
      tls: { insecure: true },
    });
    expect(insecure.status).toBe(200);
    const trusted = await sendPrepared(await prepareRequest({ method: "GET", url: `${tlsServer.url}/echo` }, ctx, {}, "."), {
      tls: { caFile: certs.caCert },
    });
    expect(trusted.status).toBe(200);

    const h2 = await startHttp2Server({ key: fs.readFileSync(certs.serverKey), cert: fs.readFileSync(certs.serverCert) });
    closers.push(h2.close);
    const h2res = await sendPrepared(await prepareRequest({ method: "GET", url: `${h2.url}/h2` }, ctx, {}, "."), {
      tls: { caFile: certs.caCert },
      http2: true,
    });
    expect(h2res.status).toBe(200);

    const origin = await startMockServer();
    closers.push(origin.close);
    const proxy = await startProxyServer();
    closers.push(proxy.close);
    const proxied = await sendPrepared(await prepareRequest({ method: "GET", url: `${origin.url}/echo` }, ctx, {}, "."), {
      proxyUrl: proxy.url,
    });
    expect(proxied.status).toBe(200);
    expect(proxy.hits.length).toBeGreaterThan(0);
    const skipped = await sendPrepared(await prepareRequest({ method: "GET", url: `${origin.url}/echo` }, ctx, {}, "."), {
      proxyUrl: proxy.url,
      noProxy: "127.0.0.1",
    });
    expect(skipped.status).toBe(200);
    expect(resolveProxy("https://api.example.test", { noProxy: "*" })).toBeUndefined();
  }, 20000);

  it("covers importers, curl parse errors, snippets, reporters, scripts, and collection discovery", async () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "imp-"));
    const postman = path.join(dest, "c.json");
    fs.writeFileSync(
      postman,
      JSON.stringify({
        info: { name: "Bodies" },
        item: [
          {
            name: "Form",
            request: {
              method: "POST",
              url: "https://example.test",
              body: { mode: "urlencoded", urlencoded: [{ key: "a", value: "1" }] },
              auth: { type: "basic", basic: [{ key: "username", value: "u" }, { key: "password", value: "p" }] },
            },
          },
          {
            name: "Multi",
            request: {
              method: "POST",
              url: { raw: "https://example.test/upload" },
              body: { mode: "formdata", formdata: [{ key: "f", type: "file", src: "a.txt" }] },
              auth: { type: "apikey", apikey: [{ key: "key", value: "X-Key" }, { key: "value", value: "v" }, { key: "in", value: "query" }] },
            },
          },
          {
            name: "Gql",
            request: { method: "POST", url: "https://example.test/gql", body: { mode: "graphql", graphql: { query: "{a}" } } },
          },
          { name: "Raw", request: { method: "POST", url: "https://example.test", body: { mode: "raw", raw: "hello" } } },
        ],
      }),
    );
    importPostmanCollection(postman, path.join(dest, "pm"));
    const envFile = path.join(dest, "env.json");
    fs.writeFileSync(envFile, JSON.stringify({ name: "ci", values: [{ key: "baseUrl", value: "https://x" }, { key: "token", value: "s", type: "secret" }] }));
    importPostmanEnvironment(envFile, path.join(dest, "pm"));
    expect(loadCollection(path.join(dest, "pm")).environments[0].secrets).toContain("token");

    const bruDir = path.join(dest, "bru");
    fs.mkdirSync(path.join(bruDir, "environments"), { recursive: true });
    fs.writeFileSync(path.join(bruDir, "bruno.json"), JSON.stringify({ name: "B" }));
    fs.writeFileSync(
      path.join(bruDir, "basic.bru"),
      "meta {\n  name: Basic\n  seq: 1\n}\n\npost {\n  url: /login\n  body: json\n  auth: basic\n}\n\nauth:basic {\n  username: u\n  password: p\n}\n\nbody:json {\n  {\"a\":1}\n}\n\nscript:pre-request {\n  console.log(1)\n}\n",
    );
    fs.writeFileSync(path.join(bruDir, "environments", "local.bru"), "vars {\n  host: localhost\n  secret:token: abc\n}\n");
    importBruno(bruDir, path.join(dest, "from-bru"));
    expect(loadCollection(path.join(dest, "from-bru")).requests[0].data.request.auth?.type).toBe("basic");

    const oa = path.join(dest, "oa3.yaml");
    fs.writeFileSync(
      oa,
      "openapi: 3.0.3\ninfo:\n  title: OA3\nservers:\n  - url: https://oa.example\npaths:\n  /pets/{id}:\n    get:\n      summary: Get pet\n      parameters:\n        - name: id\n          in: path\n        - name: verbose\n          in: query\n          required: true\n        - name: X-Trace\n          in: header\n    post:\n      summary: Create\n      requestBody:\n        content:\n          application/json:\n            example:\n              name: a\n",
    );
    importOpenApi(oa, path.join(dest, "oa"));
    expect(loadCollection(path.join(dest, "oa")).requests.length).toBe(2);

    expect(() => requestFromCurl("wget x")).toThrow(/curl/);
    expect(() => requestFromCurl("curl -X GET")).toThrow(/URL/);
    const parsed = requestFromCurl("curl --url https://example.test -u user:pass -H 'Accept: application/json' --data 'plain'");
    expect(parsed.request.auth?.type).toBe("basic");

    const curl = toCurl({
      kind: "request",
      name: "all",
      request: {
        method: "POST",
        url: "https://example.test",
        headers: [{ name: "X-A", value: "1" }, { name: "Skip", value: "x", enabled: false }],
        auth: { type: "basic", username: "u", password: "p" },
        body: { type: "raw", raw: "hi" },
      },
    });
    expect(curl).toContain("-u");
    expect(toCurl({ kind: "request", name: "g", request: { method: "POST", url: "/", body: { type: "graphql", graphql: { query: "{a}", variables: "{}" } } } })).toContain("query");

    const req = { method: "GET" as const, url: "https://example.test", headers: [{ name: "A", value: "1" }] };
    const facade = createRequestFacade(req);
    facade.setUrl("/x");
    facade.setMethod("POST");
    facade.setBody("raw");
    facade.setBody({ a: 1 });
    expect(facade.getUrl()).toBe("/x");
    const resFacade = createResponseFacade({
      status: 201,
      statusText: "Created",
      headers: { "content-type": "application/json" },
      bodyText: "{\"ok\":true}",
      bodyJson: { ok: true },
      timeMs: 3,
      sizeBytes: 11,
    });
    expect(resFacade.getStatusText()).toBe("Created");
    expect(resFacade.getHeader("content-type")).toContain("json");
    expect(resFacade.getResponseTime()).toBe(3);
    const runtime = { req: facade, res: resFacade, vars: {} as Record<string, string>, logs: [] as string[], tests: [] as Array<{ name: string; passed: boolean; error?: string }> };
    await runScript("x360.setEnvVar('a', 1); console.warn('w'); test('fail', function(){ expect(1).to.equal(2); });", runtime);
    expect(runtime.tests[0].passed).toBe(false);

    const out = fs.mkdtempSync(path.join(os.tmpdir(), "rep-"));
    const summary = {
      collection: "C&C",
      startedAt: "",
      finishedAt: "",
      durationMs: 1,
      total: 1,
      passed: 1,
      failed: 0,
      skipped: 0,
      results: [{ name: "ok", relativePath: "a", method: "GET", url: "/", timeMs: 1, passed: true, assertions: [], extracts: {}, logs: [] }],
    };
    const written = writeReports(summary, ["json", "junit", "html"], out);
    expect(written.files).toHaveLength(3);
    expect(renderJUnit(summary)).toContain("testcase");
    expect(() => writeReports(summary, ["nope"], out)).toThrow(/Unknown reporter/);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "find-"));
    const nested = path.join(root, "deep", "col");
    saveCollection(nested, { kind: "collection", name: "N", version: 1 });
    expect(findCollections(root)).toContain(nested);
    expect(() => loadCollection(path.join(root, "missing"))).toThrow(/missing/);
  });

  it("masks secrets in runner error paths and retries a flaky endpoint", async () => {
    (globalThis as { __flaky?: number }).__flaky = 0;
    const server = await startMockServer();
    closers.push(server.close);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sec-"));
    saveCollection(dir, { kind: "collection", name: "Sec", version: 1, baseUrl: server.url });
    saveEnvironment(dir, { kind: "environment", name: "local", secrets: ["API_TOKEN"] });
    process.env.API_TOKEN = "super-secret-token";
    saveRequest(path.join(dir, "secret.x360.yaml"), {
      kind: "request",
      name: "Secret",
      request: { method: "GET", url: "/echo?token={{secret:API_TOKEN}}" },
      tests: [{ name: "status", expression: "res.status === 200" }],
    });
    saveRequest(path.join(dir, "flaky.x360.yaml"), {
      kind: "request",
      name: "Flaky",
      seq: 2,
      request: { method: "GET", url: "/flaky?n=1" },
      tests: [{ name: "ok", expression: "res.status === 200" }],
    });
    const summary = await runCollection({ collectionDir: dir, envName: "local", retry: 1, cwd: dir });
    const blob = JSON.stringify(summary);
    expect(blob).not.toContain("super-secret-token");
    expect(summary.results.find((r) => r.name === "Flaky")?.passed).toBe(true);
  });
});

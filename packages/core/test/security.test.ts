import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createRequestFacade, runScript } from "../src/script/sandbox.js";
import { luhnValid, redactText } from "../src/security/redact.js";
import { safeJoin, safeMerge } from "../src/security/paths.js";
import { assertHttpUrl, assertPublicUrl, isPrivateAddress } from "../src/security/ssrf.js";
import { runCollection } from "../src/runner/run.js";
import { writeReports } from "../src/reporters/index.js";
import { startMockServer as startRoverMock } from "../src/mock/server.js";
import { runHttpFile } from "../src/httpfile/run.js";
import { captureAuthorizationCode, isLocalRedirect } from "../src/http/oauth-callback.js";
import { parseHttpFile } from "../src/httpfile/parse.js";
import { protocolSha1Base64 } from "../src/http/protocol-crypto.js";
import { isSensitiveHeader } from "../src/security/redact.js";
import { parseYamlSafe } from "../src/security/yaml-safe.js";
import { writeFileAtomic } from "../src/security/atomic.js";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { startMockServer } from "./helpers/mock-server.js";
import { explainError, formatHelp } from "../src/errors.js";
import { runPipeline } from "../src/pipeline/request-pipeline.js";
import { protocolRegistry } from "../src/plugins/registry.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("security controls", () => {
  it("blocks sandbox escapes and host access", async () => {
    const runtime = {
      req: createRequestFacade({ method: "GET", url: "https://example.test" }),
      vars: {} as Record<string, string>,
      logs: [] as string[],
      tests: [] as Array<{ name: string; passed: boolean; error?: string }>,
    };
    await expect(runScript("process.exit(1)", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("require('fs')", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("fetch('https://example.test')", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("this.constructor.constructor('return process')()", runtime)).rejects.toThrow(/Script error/);
  });

  it("redacts secrets, tokens, and payment card data", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
    const text = redactText("Bearer abc.def.ghi card 4111111111111111 cvv: 123 ghp_abcdefghijklmnopqrstuv", ["super-secret"]);
    expect(text).not.toContain("4111111111111111");
    expect(text).not.toContain("ghp_");
    expect(text).toContain("***");
    expect(redactText("keep 12345", [])).toContain("12345");
  });

  it("blocks path traversal, prototype pollution, and unsafe YAML", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "safe-"));
    expect(() => safeJoin(root, "..", "etc", "passwd")).toThrow(/traversal/);
    const merged = safeMerge({ ok: true }, JSON.parse('{"__proto__": {"polluted": true}, "name": "a"}'));
    expect((merged as { name: string }).name).toBe("a");
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(() => parseYamlSafe("a: !!js/function 'function () {}'", "bad.yaml")).toThrow(/YAML/);
    expect(() => parseYamlSafe("name: [unterminated", "bad.yaml")).toThrow(/bad.yaml/);
    const file = path.join(root, "out.yaml");
    writeFileAtomic(file, "kind: request\n");
    expect(fs.readFileSync(file, "utf8")).toContain("request");
  });

  it("blocks private addresses when the SSRF guard is on", async () => {
    expect(isPrivateAddress("127.0.0.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    await expect(assertPublicUrl("http://10.0.0.8/secret")).rejects.toThrow(/SSRF/);
    await expect(assertPublicUrl("http://169.254.169.254/latest")).rejects.toThrow(/SSRF/);
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow(/SSRF/);
    await assertPublicUrl("http://127.0.0.1/ok", true);
  });

  it("strips authorization on cross-origin redirects", async () => {
    const target = await startMockServer({
      handler: (req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ authorization: req.headers.authorization || null, cookie: req.headers.cookie || null }));
      },
    });
    const origin = await startMockServer({
      handler: (_req, res) => {
        res.statusCode = 302;
        res.setHeader("location", `${target.url}/echo`);
        res.end();
      },
    });
    try {
      const prepared = await prepareRequest(
        { method: "GET", url: `${origin.url}/go`, headers: [{ name: "Authorization", value: "Bearer secret-token" }] },
        ctx,
        {},
        ".",
      );
      const response = await sendPrepared(prepared);
      expect(response.bodyJson).toMatchObject({ authorization: null });
      expect(response.timeline?.redirects.length).toBe(1);
      expect(JSON.stringify(response.timeline?.requestHeaders || {})).not.toContain("secret-token");
    } finally {
      await origin.close();
      await target.close();
    }
  });

  it("explains errors in plain language and runs the request pipeline", async () => {
    const help = explainError(new Error("DNS lookup failed: nope"));
    expect(help.code).toBe("X360_DNS");
    expect(formatHelp(help, { filePath: "req.x360.yaml", line: 4 })).toContain("Fix:");
    const seen: string[] = [];
    await runPipeline({}, [
      async (_ctx, next) => {
        seen.push("a");
        await next();
      },
      async () => {
        seen.push("b");
      },
    ]);
    expect(seen).toEqual(["a", "b"]);
    expect(protocolRegistry.get("grpc")?.supported).toBe(true);
  });

  it("redacts OAuth tokens, cloud keys, cookies, and passphrases", () => {
    const text = redactText(
      'access_token=oauth-access-value refresh_token: "oauth-refresh-value" AccountKey=azurestoragekey== passphrase: cert-pass AWS AKIAIOSFODNN7EXAMPLE jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature cookie session=abc',
    );
    expect(text).not.toContain("oauth-access-value");
    expect(text).not.toContain("oauth-refresh-value");
    expect(text).not.toContain("azurestoragekey");
    expect(text).not.toContain("cert-pass");
    expect(text).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(text).toContain("***");
  });

  it("scans run outputs so secrets do not leak", async () => {
    const secret = "leak-scan-secret-value";
    const server = await startMockServer({
      handler: (req, res) => {
        res.setHeader("content-type", "application/json");
        res.setHeader("set-cookie", "session=cookie-secret-value");
        res.end(JSON.stringify({ authorization: req.headers.authorization || "", echoed: secret }));
      },
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-leak-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), `kind: collection\nname: Leak\nversion: 1\nbaseUrl: ${server.url}\n`);
    fs.writeFileSync(
      path.join(dir, "secret.x360.yaml"),
      "kind: request\nname: Secret\nrequest:\n  method: GET\n  url: /echo\n  auth:\n    type: bearer\n    token: \"{{API_TOKEN}}\"\nscripts:\n  post: |\n    console.log(pm.response.text());\n",
    );
    try {
      const summary = await runCollection({
        collectionDir: dir,
        secretValues: { API_TOKEN: secret },
        envVars: {},
      });
      const out = fs.mkdtempSync(path.join(os.tmpdir(), "x360-leak-out-"));
      writeReports(summary, ["json", "junit", "html", "console"], out);
      const scanned = [
        JSON.stringify(summary),
        fs.readFileSync(path.join(dir, ".x360", "history.jsonl"), "utf8"),
        fs.readFileSync(path.join(out, "x360-report.json"), "utf8"),
        fs.readFileSync(path.join(out, "x360-junit.xml"), "utf8"),
        fs.readFileSync(path.join(out, "x360-report.html"), "utf8"),
        summary.results[0].logs.join("\n"),
      ].join("\n");
      expect(scanned).not.toContain(secret);
      expect(summary.results[0].logs.join("\n")).toContain("***");
    } finally {
      await server.close();
    }
  });

  it("blocks additional sandbox escape attempts", async () => {
    const runtime = {
      req: createRequestFacade({ method: "GET", url: "https://example.test" }),
      vars: {} as Record<string, string>,
      logs: [] as string[],
      tests: [] as Array<{ name: string; passed: boolean; error?: string }>,
    };
    await expect(runScript("Function('return process')()", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("require('node:fs').readFileSync('/etc/passwd')", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("process.binding('fs')", runtime)).rejects.toThrow(/Script error/);
    await runScript("pm.sendRequest('https://example.test')", runtime);
    expect(runtime.logs.join("\n")).toMatch(/sendRequest/);
  });

  it("skips scripts when the workspace is untrusted", async () => {
    const server = await startMockServer({
      handler: (_req, res) => {
        res.end("ok");
      },
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-trust-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), `kind: collection\nname: Trust\nversion: 1\nbaseUrl: ${server.url}\n`);
    fs.writeFileSync(
      path.join(dir, "a.x360.yaml"),
      "kind: request\nname: A\nrequest:\n  method: GET\n  url: /ok\nscripts:\n  pre: |\n    console.log('ran');\n",
    );
    try {
      const summary = await runCollection({ collectionDir: dir, scriptsEnabled: false });
      expect(summary.results[0].logs.join("\n")).toContain("Restricted Mode");
      expect(summary.results[0].logs.join("\n")).not.toContain("ran");
    } finally {
      await server.close();
    }
  });

  it("rejects redirects to file URLs and keeps mocks on loopback", async () => {
    expect(() => assertHttpUrl("file:///etc/passwd")).toThrow(/SSRF/);
    await expect(assertPublicUrl("file:///etc/passwd", true)).rejects.toThrow(/SSRF/);
    const origin = await startMockServer({
      handler: (_req, res) => {
        res.statusCode = 302;
        res.setHeader("location", "file:///etc/passwd");
        res.end();
      },
    });
    try {
      const prepared = await prepareRequest({ method: "GET", url: `${origin.url}/go` }, ctx, {}, ".");
      await expect(sendPrepared(prepared)).rejects.toThrow(/SSRF/);
    } finally {
      await origin.close();
    }
    const mock = await startRoverMock([{ method: "GET", path: "/health", status: 200, body: "ok" }]);
    try {
      expect(mock.host).toBe("127.0.0.1");
      expect(mock.url.startsWith("http://127.0.0.1:")).toBe(true);
    } finally {
      await mock.close();
    }
  });

  it("keeps private http environment values out of YAML and captures a local OAuth code", async () => {
    const parsed = parseHttpFile(`@${" ".repeat(40)}name = value\nGET https://example.test\n`);
    expect(parsed.requests).toHaveLength(1);
    const secret = "private-http-secret";
    const server = await startMockServer({
      handler: (req, res) => {
        res.end(String(req.headers["x-token"] || ""));
      },
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-private-http-"));
    fs.writeFileSync(path.join(dir, "http-client.private.env.json"), JSON.stringify({ local: { token: secret } }));
    const file = path.join(dir, "call.http");
    fs.writeFileSync(file, `GET ${server.url}/echo\nx-token: {{token}}\n`);
    try {
      const summary = await runHttpFile(file, { envName: "local", cwd: dir });
      expect(JSON.stringify(summary)).not.toContain(secret);
      expect(summary.results[0].status).toBe(200);
    } finally {
      await server.close();
    }

    expect(isLocalRedirect("https://evil.example/callback")).toBe(false);
    expect(isLocalRedirect("not a url")).toBe(false);
    expect(isLocalRedirect("http://127.0.0.1:9/callback")).toBe(true);
    expect(protocolSha1Base64("body").length).toBeGreaterThan(4);
    expect(isSensitiveHeader("X-Api-Key")).toBe(true);
    expect(redactText("access_token=")).toContain("access_token=");
    expect(redactText("note access_token")).toContain("access_token");
    expect(redactText("AccountKey=")).toContain("AccountKey=");
    await expect(captureAuthorizationCode({ authorizationUrl: "", clientId: "client" })).rejects.toThrow(/authorizationUrl/);
    await expect(
      captureAuthorizationCode({ authorizationUrl: "https://auth.example/authorize", clientId: "client", redirectUri: "https://evil.example/cb" }),
    ).rejects.toThrow(/localhost/);
    await expect(
      captureAuthorizationCode({ authorizationUrl: "https://auth.example/authorize", clientId: "client", scope: "openid", timeoutMs: 30 }),
    ).rejects.toThrow(/timed out/);
    let ready: { redirectUri: string; state: string } | undefined;
    const pending = captureAuthorizationCode({
      authorizationUrl: "https://auth.example/authorize",
      clientId: "client",
      timeoutMs: 5000,
      onReady: (info) => {
        ready = info;
      },
    });
    await expect.poll(() => ready?.redirectUri).toBeTruthy();
    const rejected = expect(pending).rejects.toThrow(/state/);
    const bad = await fetch(`${ready!.redirectUri}?code=abc&state=wrong`);
    expect(bad.status).toBe(400);
    await rejected;
    let ready2: { redirectUri: string; state: string; authorizeUrl: string } | undefined;
    const pending2 = captureAuthorizationCode({
      authorizationUrl: "https://auth.example/authorize",
      clientId: "client",
      timeoutMs: 5000,
      scope: "openid",
      onReady: (info) => {
        ready2 = info;
      },
    });
    await expect.poll(() => ready2?.authorizeUrl).toContain("code_challenge_method=S256");
    const ok = await fetch(`${ready2!.redirectUri}?code=good-code&state=${ready2!.state}`);
    expect(ok.status).toBe(200);
    await expect(pending2).resolves.toMatchObject({ code: "good-code" });
  });
});

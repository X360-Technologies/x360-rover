import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyAuth } from "../src/http/auth.js";
import { resetKerberosLoader, setKerberosLoader } from "../src/http/negotiate.js";
import { importInsomnia } from "../src/import/insomnia.js";
import { importOpenApi } from "../src/import/openapi.js";
import { importPostmanCollection } from "../src/import/postman.js";
import { loadCollection } from "../src/format/yaml.js";
import { runCollection } from "../src/runner/run.js";
import { routesFromOpenApi, startMockServer } from "../src/mock/server.js";
import { runScript, createRequestFacade } from "../src/script/sandbox.js";
import { ntlmType1, ntlmType3 } from "../src/http/ntlm.js";
import { protocolHmac, protocolMd5Hex, protocolSha1Base64, protocolSha256Hex } from "../src/http/protocol-crypto.js";
import { createHash, createHmac } from "node:crypto";

const fixtureRoot = path.resolve(__dirname, "../../../fixtures");

describe("1.2 completion", () => {
  it("imports vendored Postman, Insomnia, and Petstore fixtures", () => {
    const postmanDest = fs.mkdtempSync(path.join(os.tmpdir(), "pm-fix-"));
    importPostmanCollection(path.join(fixtureRoot, "postman/pm-scripts.postman_collection.json"), postmanDest);
    const postman = loadCollection(postmanDest);
    expect(postman.requests[0].data.scripts?.post).toContain("pm.test");
    expect(postman.requests[0].data.request.auth?.type).toBe("bearer");

    const insomniaDest = fs.mkdtempSync(path.join(os.tmpdir(), "ins-fix-"));
    importInsomnia(path.join(fixtureRoot, "insomnia/export.json"), insomniaDest);
    expect(loadCollection(insomniaDest).requests[0].data.request.auth?.type).toBe("bearer");
    const rich = path.join(insomniaDest, "rich.json");
    fs.writeFileSync(rich, JSON.stringify({
      __export_format: 5,
      resources: [
        { _type: "workspace", name: "Rich" },
        { _type: "request", name: "Basic", method: "POST", url: "/basic", authentication: { type: "basic", username: "a", password: "b" }, body: { mimeType: "application/json", text: "{}" } },
        { _type: "request", name: "Digest", method: "GET", url: "/digest", authentication: { type: "digest", username: "a", password: "b" } },
        { _type: "request", name: "Key", method: "GET", url: "/key", authentication: { type: "apikey", key: "X-Key", value: "v", addTo: "queryParams" } },
        { _type: "request", name: "Oauth", method: "GET", url: "/oauth", authentication: { type: "oauth2", grantType: "authorization_code", accessTokenUrl: "https://auth.example/token", clientId: "id" } },
        { _type: "request", name: "Oauth1", method: "GET", url: "/oauth1", authentication: { type: "oauth1", consumerKey: "k", consumerSecret: "s" } },
        { _type: "request", name: "Ntlm", method: "GET", url: "/ntlm", authentication: { type: "ntlm", username: "a", password: "b" } },
        { _type: "request", name: "Hawk", method: "GET", url: "/hawk", authentication: { type: "hawk", id: "id", key: "key" } },
        { _type: "request", name: "None", method: "GET", url: "/none", authentication: { type: "none" } },
      ],
    }));
    const richDest = fs.mkdtempSync(path.join(os.tmpdir(), "ins-rich-"));
    importInsomnia(rich, richDest);
    expect(loadCollection(richDest).requests.map((item) => item.data.request.auth?.type).sort()).toEqual(["apikey", "basic", "digest", "hawk", "none", "ntlm", "oauth1", "oauth2"]);

    const petDest = fs.mkdtempSync(path.join(os.tmpdir(), "pet-fix-"));
    importOpenApi(path.join(fixtureRoot, "petstore/openapi.json"), petDest);
    const pet = loadCollection(petDest);
    expect(pet.requests.length).toBeGreaterThan(5);
    expect(pet.requests.some((item) => item.data.request.auth?.type === "apikey" || item.data.request.auth?.type === "oauth2")).toBe(true);
  });

  it("serves the Petstore fixture from a local mock", async () => {
    const spec = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "petstore/openapi.json"), "utf8"));
    const mock = await startMockServer(routesFromOpenApi(spec), { port: 0 });
    try {
      const res = await fetch(`${mock.url}/pet/findByStatus?status=available`);
      expect(res.status).toBe(200);
    } finally {
      await mock.close();
    }
  });

  it("runs pm.sendRequest through the sandbox bridge", async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, token: "secret-token-value" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const logs: string[] = [];
    try {
      await runScript(
        `const response = pm.sendRequest("http://127.0.0.1:${port}/echo"); pm.environment.set("status", String(response.code));`,
        {
          req: createRequestFacade({ method: "GET", url: "http://127.0.0.1/echo" }),
          vars: {},
          logs,
          tests: [],
          sendRequest: async (spec) => {
            const res = await fetch(spec.url);
            return { status: res.status, headers: {}, body: await res.text() };
          },
        },
      );
      expect(logs.join("\n")).toContain("pm.sendRequest");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it("uses Kerberos when the optional helper is present and falls back otherwise", async () => {
    const headers: Record<string, string> = {};
    const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };
    setKerberosLoader(async () => ({
      initializeClient: async () => ({ step: async () => "spnego-token" }),
    }));
    await applyAuth({ type: "negotiate" }, headers, new URL("https://api.example.test/"), ctx);
    expect(headers.Authorization).toBe("Negotiate spnego-token");
    resetKerberosLoader();
    const fallback: Record<string, string> = {};
    const warned = await applyAuth({ type: "negotiate", negotiate: { token: "supplied" } }, fallback, new URL("https://api.example.test/"), ctx);
    expect(fallback.Authorization).toBe("Negotiate supplied");
    expect(warned.warnings.join(" ")).toMatch(/kerberos|token/i);
    setKerberosLoader(async () => ({
      initializeClient: async () => ({ step: async () => { throw new Error("no ticket"); } }),
    }));
    const recovered: Record<string, string> = {};
    await applyAuth({ type: "negotiate", negotiate: { token: "fallback" } }, recovered, new URL("https://api.example.test/"), ctx);
    expect(recovered.Authorization).toBe("Negotiate fallback");
    await expect(applyAuth({ type: "negotiate" }, {}, new URL("https://api.example.test/"), ctx)).rejects.toThrow(/Kerberos/);
    resetKerberosLoader();
    const missing: Record<string, string> = {};
    const missingWarn = await applyAuth({ type: "negotiate" }, missing, new URL("https://api.example.test/"), ctx);
    expect(missingWarn.warnings.join(" ")).toMatch(/kerberos/);
  });

  it("explains when Azure CLI or gcloud is missing", async () => {
    const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };
    const previousPath = process.env.PATH;
    process.env.PATH = "/nonexistent";
    try {
      await expect(applyAuth({ type: "azure", azure: { mode: "azure_cli" } }, {}, new URL("https://management.azure.com/"), ctx)).rejects.toThrow(/Azure CLI/);
      await expect(applyAuth({ type: "google", google: { mode: "gcloud" } }, {}, new URL("https://example.test/"), ctx)).rejects.toThrow(/gcloud/);
    } finally {
      process.env.PATH = previousPath;
    }
  });

  it("reads Azure managed identity from a mocked IMDS endpoint", async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ access_token: "imds-token" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const previous = process.env.IDENTITY_ENDPOINT;
    process.env.IDENTITY_ENDPOINT = `http://127.0.0.1:${port}/token`;
    try {
      const headers: Record<string, string> = {};
      await applyAuth(
        { type: "azure", azure: { mode: "managed_identity", scope: "https://management.azure.com/" } },
        headers,
        new URL("https://management.azure.com/"),
        { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} },
      );
      expect(headers.Authorization).toBe("Bearer imds-token");
    } finally {
      if (previous === undefined) delete process.env.IDENTITY_ENDPOINT;
      else process.env.IDENTITY_ENDPOINT = previous;
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });

  it("matches Node for protocol request hashes", () => {
    const sample = "The quick brown fox jumps over the lazy dog";
    expect(protocolMd5Hex(sample)).toBe(createHash("md5").update(sample).digest("hex"));
    expect(protocolSha1Base64(sample)).toBe(createHash("sha1").update(sample).digest("base64"));
    expect(protocolSha256Hex(sample)).toBe(createHash("sha256").update(sample).digest("hex"));
    expect(protocolHmac("md5", "key", sample).equals(createHmac("md5", "key").update(sample).digest())).toBe(true);
    expect(protocolHmac("sha1", "key", sample).equals(createHmac("sha1", "key").update(sample).digest())).toBe(true);
    expect(protocolHmac("sha256", "key", sample).equals(createHmac("sha256", "key").update(sample).digest())).toBe(true);
  });

  it("builds a native NTLM type 3 response", () => {
    expect(ntlmType1().length).toBeGreaterThan(10);
    const challenge = Buffer.alloc(48);
    challenge.write("NTLMSSP\0", 0, "ascii");
    challenge.writeUInt32LE(2, 8);
    const header = `NTLM ${challenge.toString("base64")}`;
    expect(ntlmType3(header, "ada", "pw", "DOM").length).toBeGreaterThan(10);
  });

  it("runs an imported Postman collection against a local mock", async () => {
    const server = http.createServer((_req, res) => {
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "pm-run-"));
    importPostmanCollection(path.join(fixtureRoot, "postman/pm-scripts.postman_collection.json"), dest);
    try {
      const summary = await runCollection({
        collectionDir: dest,
        envVars: { baseUrl: `http://127.0.0.1:${port}`, token: "local" },
        noEnvironment: true,
      });
      expect(summary.results[0].status).toBe(200);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});

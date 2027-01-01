import http from "node:http";
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateExchange } from "../src/contract/validate.js";
import { importOpenApi } from "../src/import/openapi.js";
import { importPostmanCollection } from "../src/import/postman.js";
import { importInsomnia } from "../src/import/insomnia.js";
import { loadCollection } from "../src/format/yaml.js";
import { parseHttpFile } from "../src/httpfile/parse.js";
import { parseYamlSafe } from "../src/security/yaml-safe.js";
import { interpolate } from "../src/vars/resolve.js";
import { importBruno } from "../src/import/bruno.js";
import { prepareRequest } from "../src/http/execute.js";
import { sendPrepared } from "../src/http/client.js";
import { startMockServer } from "../src/mock/server.js";

const ctx = { vars: {}, secrets: { names: new Set<string>(), values: {} }, processEnv: process.env };

describe("1.2.1 bug hunt regressions", () => {
  it("follows chained $ref schemas and rejects a value of the wrong type", () => {
    const doc = {
      paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { $ref: "#/components/schemas/A" } } } } } } } },
      components: { schemas: { A: { $ref: "#/components/schemas/B" }, B: { type: "string" } } },
    };
    const result = validateExchange(doc, { method: "GET", url: "http://x/x" }, { status: 200, headers: { "content-type": "application/json" }, body: 12 });
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes("should be a string"))).toBe(true);
  });

  it("rejects a $ref cycle instead of accepting any body", () => {
    const doc = {
      paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { $ref: "#/components/schemas/Loop" } } } } } } } },
      components: { schemas: { Loop: { $ref: "#/components/schemas/Loop", type: "string" } } },
    };
    const result = validateExchange(doc, { method: "GET", url: "http://x/x" }, { status: 200, headers: { "content-type": "application/json" }, body: 12 });
    expect(result.ok).toBe(false);
  });

  it("enforces anyOf, exclusive oneOf, formats, and discriminators", () => {
    const anyOf = validateExchange(
      { paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { anyOf: [{ type: "string" }, { type: "number" }] } } } } } } } } },
      { method: "GET", url: "http://x/x" },
      { status: 200, headers: { "content-type": "application/json" }, body: true },
    );
    expect(anyOf.ok).toBe(false);

    const oneOf = validateExchange(
      { paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { oneOf: [{ type: "string" }, { minLength: 1 }] } } } } } } } } },
      { method: "GET", url: "http://x/x" },
      { status: 200, headers: { "content-type": "application/json" }, body: "a" },
    );
    expect(oneOf.issues.some((issue) => issue.message.includes("more than one"))).toBe(true);

    const email = validateExchange(
      { paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { type: "string", format: "email" } } } } } } } } },
      { method: "GET", url: "http://x/x" },
      { status: 200, headers: { "content-type": "application/json" }, body: "not-an-email" },
    );
    expect(email.ok).toBe(false);

    const tagged = validateExchange(
      { paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { discriminator: { propertyName: "kind" }, type: "object" } } } } } } } } },
      { method: "GET", url: "http://x/x" },
      { status: 200, headers: { "content-type": "application/json" }, body: { name: "rex" } },
    );
    expect(tagged.ok).toBe(false);
  });

  it("keeps spaces in an HTTP file URL and drops the HTTP version token", () => {
    const parsed = parseHttpFile("GET https://example.test/search?q=a b HTTP/1.1\nAccept: application/json\n");
    expect(parsed.requests[0]?.url).toBe("https://example.test/search?q=a b");
  });

  it("explains a header value that HTTP cannot send", async () => {
    const server = http.createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    await expect(sendPrepared(await prepareRequest({
      method: "GET",
      url: `http://127.0.0.1:${port}/h`,
      headers: [{ name: "X-Emoji", value: "snowman ☃" }],
    }, ctx, {}, "."))).rejects.toThrow(/Header X-Emoji contains a character/);
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it("imports Swagger 2 path defaults, bodies, and implicit OAuth as a bearer token", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swagger2-"));
    const spec = path.join(dir, "swagger.json");
    fs.writeFileSync(spec, JSON.stringify({
      swagger: "2.0",
      info: { title: "Pets" },
      host: "example.test",
      basePath: "/v2",
      securityDefinitions: {
        petstore_auth: { type: "oauth2", flow: "implicit", authorizationUrl: "https://example.test/oauth/authorize" },
      },
      paths: {
        "/pet/{petId}": {
          get: {
            parameters: [{ name: "petId", in: "path", required: true, type: "integer" }],
            security: [{ petstore_auth: ["read:pets"] }],
            responses: { "200": { description: "ok" } },
          },
        },
        "/pet": {
          post: {
            parameters: [{ name: "body", in: "body", required: true, schema: { type: "object" } }],
            responses: { "200": { description: "ok" } },
          },
        },
        "/pet/findByStatus": {
          get: {
            parameters: [{ name: "status", in: "query", required: true, type: "string", default: "available" }],
            responses: { "200": { description: "ok" } },
          },
        },
      },
    }));
    const dest = path.join(dir, "out");
    importOpenApi(spec, dest);
    const loaded = loadCollection(dest);
    const byId = loaded.requests.find((item) => item.data.request.url.includes("petId"));
    expect(byId?.data.request.url).toBe("/pet/{{petId}}");
    expect(byId?.data.request.auth?.type).toBe("bearer");
    expect(loaded.collection.variables?.petId).toBe("1");
    const created = loaded.requests.find((item) => item.data.request.method === "POST");
    expect(created?.data.request.body?.type).toBe("json");
    const status = loaded.requests.find((item) => item.data.request.url.includes("findByStatus"));
    expect(status?.data.request.params?.[0]?.value).toBe("available");
  });

  it("imports Postman v2 string headers, object auth, and URLs without raw", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-v2-"));
    const spec = path.join(dir, "collection.json");
    fs.writeFileSync(spec, JSON.stringify({
      info: { name: "v2" },
      item: [
        { name: "same", request: "https://example.test/a" },
        { name: "same", request: { method: "POST", url: "https://example.test/b", header: "X-Test: yes" } },
        { name: "auth", request: { url: { protocol: "https", host: "example.test", path: ["v1", "x"] }, auth: { type: "basic", basic: { username: "ada", password: "pw" } } } },
      ],
    }));
    const dest = path.join(dir, "out");
    importPostmanCollection(spec, dest);
    const loaded = loadCollection(dest);
    expect(loaded.requests.map((item) => item.data.name).sort()).toEqual(["auth", "same", "same 2"]);
    const posted = loaded.requests.find((item) => item.data.request.method === "POST");
    expect(posted?.data.request.headers?.[0]).toMatchObject({ name: "X-Test", value: "yes" });
    const auth = loaded.requests.find((item) => item.data.name === "auth");
    expect(auth?.data.request.url).toContain("example.test");
    expect(auth?.data.request.auth).toMatchObject({ type: "basic", username: "ada" });
  });

  it("imports an Insomnia v5 YAML collection and uniquifies duplicate names", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ins-v5-"));
    const spec = path.join(dir, "collection.yaml");
    fs.writeFileSync(spec, "type: collection.insomnia.rest/5.0\nname: Flights\ncollection:\n  - name: List\n    method: GET\n    url: https://example.test/flights\n  - name: List\n    method: GET\n    url: https://example.test/flights?page=2\n");
    const dest = path.join(dir, "out");
    importInsomnia(spec, dest);
    const loaded = loadCollection(dest);
    expect(loaded.requests.map((item) => item.data.name)).toEqual(["List", "List 2"]);
  });

  it("loads imported scripts that contain HTML closing tags", () => {
    const parsed = parseYamlSafe<{ body: string }>("body: 'Hello Bruno!</h2>'\n", "cheerio.yaml");
    expect(parsed.body).toContain("</h2>");
    expect(() => parseYamlSafe("value: !<tag:example.com,2000:foo> bar\n", "tag.yaml")).toThrow(/tags/);
  });

  it("interpolates object paths and array indexes stored by scripts", () => {
    const ctx = {
      vars: { arr: "[1,2,3]", obj: "{\"foo\":{\"bar\":1},\"nil\":null}" },
      secrets: { names: new Set<string>(), values: {} },
      processEnv: {},
    };
    expect(interpolate("{{arr[1]}} {{obj.foo.bar}} {{obj.nil}} {{obj.missing}}", ctx)).toBe("2 1 null {{obj.missing}}");
  });

  it("closes a mock server while the client connection is still idle", async () => {
    const mock = await startMockServer([{ method: "GET", path: "/x", status: 200, body: "ok" }]);
    const response = await fetch(`${mock.url}/x`);
    expect(await response.text()).toBe("ok");
    const started = Date.now();
    await mock.close();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

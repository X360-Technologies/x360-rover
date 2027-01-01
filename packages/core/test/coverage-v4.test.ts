import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyMessage, explainError, formatHelp, RoverError } from "../src/errors.js";
import { buildDigestHeader } from "../src/http/digest.js";
import { loadIterationData, parseCsv } from "../src/data/iterations.js";
import { getByJsonPath, stringifyExtracted } from "../src/vars/jsonpath.js";
import { interpolate, lookup } from "../src/vars/resolve.js";
import { parseYamlSafe } from "../src/security/yaml-safe.js";
import { assertPublicUrl, isLoopback, isPrivateAddress } from "../src/security/ssrf.js";
import { redactUnknown } from "../src/security/redact.js";
import { runPipeline } from "../src/pipeline/request-pipeline.js";
import { importerRegistry } from "../src/plugins/registry.js";
import { runGrpc, inspectGrpc } from "../src/protocol/grpc.js";
import { runSse } from "../src/protocol/sse.js";
import { runCollection } from "../src/runner/run.js";
import { findCollections, loadCollection } from "../src/format/yaml.js";
import { startMockServer } from "./helpers/mock-server.js";

const ctx = {
  vars: { host: "example.test" },
  secrets: { values: { TOKEN: "secret-value" }, names: new Set(["TOKEN"]) },
  processEnv: { TOKEN: "secret-value", EMPTY: "" },
};

describe("vitest 4 coverage for implicit branches", () => {
  it("classifies troubleshooting messages and formats help locations", () => {
    const cases: Array<[string, string]> = [
      ["circular variable a", "X360_VAR_CIRCULAR"],
      ["missing variable host", "X360_VAR_MISSING"],
      ["invalid yaml", "X360_YAML_INVALID"],
      ["schema error", "X360_SCHEMA"],
      ["duplicate request", "X360_SCHEMA"],
      ["dns lookup failed", "X360_DNS"],
      ["connection refused", "X360_CONN_REFUSED"],
      ["timed out", "X360_TIMEOUT"],
      ["timeout", "X360_TIMEOUT"],
      ["tls error", "X360_TLS"],
      ["certificate rejected", "X360_TLS"],
      ["redirect loop", "X360_REDIRECT"],
      ["ssrf blocked", "X360_SSRF"],
      ["script error", "X360_SCRIPT"],
      ["interrupted", "X360_SCRIPT"],
      ["oauth2 failed", "X360_OAUTH"],
      ["path traversal", "X360_PATH"],
      ["outside the collection", "X360_PATH"],
      ["cancelled", "X360_CANCELLED"],
      ["canceled", "X360_CANCELLED"],
      ["proxy failed", "X360_PROXY"],
      ["enoent", "X360_FILE"],
      ["no such file", "X360_FILE"],
      ["license missing", "X360_LICENSE"],
      ["something else", "X360_NETWORK"],
    ];
    for (const [message, code] of cases) {
      expect(classifyMessage(message)).toBe(code);
    }
    expect(explainError("plain failure").code).toBe("X360_NETWORK");
    expect(explainError(new Error("dns lookup failed")).message).toContain("server name");
    expect(explainError(new Error("connection refused")).message).toContain("refused");
    expect(explainError(new Error("request timeout")).message).toContain("too long");
    expect(explainError(new RoverError("X360_CONFIG", "bad config")).code).toBe("X360_CONFIG");
    const help = explainError(new Error("missing variable baseUrl"));
    expect(formatHelp(help, { filePath: "req.yaml", line: 4 })).toContain("req.yaml:4");
    expect(formatHelp(help, { filePath: "req.yaml" })).toContain("Where: req.yaml");
  });

  it("covers JSONPath, CSV, YAML tag, digest, SSRF, and redaction branches", () => {
    expect(getByJsonPath({ a: { b: 1 } }, "")).toEqual({ a: { b: 1 } });
    expect(getByJsonPath([{ id: 7 }], "$[0].id")).toBe(7);
    expect(getByJsonPath({ "full name": "Ada" }, "$['full name']")).toBe("Ada");
    expect(getByJsonPath({ a: 1 }, "$.missing.deeper")).toBeUndefined();
    expect(getByJsonPath("text", "$.a")).toBeUndefined();
    expect(getByJsonPath({ a: 1 }, "$[0]")).toBeUndefined();
    expect(() => getByJsonPath({}, "$.a b")).toThrow(/Unsupported/);
    expect(() => getByJsonPath({}, "$..a")).toThrow(/Unsupported/);
    expect(stringifyExtracted(null)).toBe("");
    expect(stringifyExtracted("x")).toBe("x");
    expect(stringifyExtracted(3)).toBe("3");
    expect(stringifyExtracted(false)).toBe("false");
    expect(stringifyExtracted({ a: 1 })).toBe('{"a":1}');

    expect(parseCsv("")).toEqual([]);
    expect(parseCsv('name,note\n"Ada","said ""hi"""\n')).toEqual([{ name: "Ada", note: 'said "hi"' }]);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iter-"));
    const jsonPath = path.join(dir, "rows.json");
    fs.writeFileSync(jsonPath, JSON.stringify([{ id: 1, skip: null }]));
    expect(loadIterationData(jsonPath)).toEqual([{ id: "1", skip: "" }]);
    fs.writeFileSync(jsonPath, JSON.stringify({ id: 1 }));
    expect(() => loadIterationData(jsonPath)).toThrow(/array/);
    fs.writeFileSync(jsonPath, JSON.stringify([null]));
    expect(() => loadIterationData(jsonPath)).toThrow(/not an object/);

    expect(parseYamlSafe("name: ok\n")).toEqual({ name: "ok" });
    expect(() => parseYamlSafe("tag: !<!custom> value\n", "tag.yaml")).toThrow(/Custom YAML/);
    expect(() => parseYamlSafe("note: !< not a tag\n", "plain.yaml")).toThrow(/YAML/);
    expect(() => parseYamlSafe("note: !<has space>\n", "space.yaml")).toThrow(/YAML/);
    expect(() => parseYamlSafe("outer:\n  constructor: true\n", "pollute.yaml")).toThrow(/Unsafe YAML/);
    expect(() => parseYamlSafe("prototype:\n  polluted: true\n", "proto.yaml")).toThrow(/Unsafe YAML/);
    expect(parseYamlSafe("items:\n  - 1\n  - name: two\n")).toEqual({ items: [1, { name: "two" }] });
    expect(() => parseYamlSafe("a: 1\na: 2\n", "dup.yaml")).toThrow(/dup.yaml/);

    const sha = buildDigestHeader('Digest realm="r", nonce="n", algorithm=SHA-256, qop="auth", opaque="zz"', "GET", "https://example.test/digest", "user", "passwd");
    expect(sha).toContain("algorithm=SHA-256");
    expect(sha).toContain("opaque=");
    expect(buildDigestHeader('Digest realm="r", nonce="n", algorithm=MD5-sess', "GET", "https://example.test/x", "u", "p")).toContain("MD5-SESS");
    expect(buildDigestHeader('Digest realm="r", nonce="n", algorithm=SHA-256-SESS', "POST", "https://example.test/x", "u", "p")).toContain("SHA-256-SESS");
    expect(buildDigestHeader('Digest realm="r", nonce="n", algorithm=SHA-512', "GET", "https://example.test/x", "u", "p")).toBeUndefined();
    expect(buildDigestHeader("Digest nonce=n", "GET", "https://example.test/x", "u", "p")).toBeUndefined();

    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateAddress("0.0.0.0")).toBe(true);
    expect(isPrivateAddress("172.16.0.1")).toBe(true);
    expect(isPrivateAddress("172.32.0.1")).toBe(false);
    expect(isPrivateAddress("fd00::1")).toBe(true);
    expect(isPrivateAddress("fe80::1")).toBe(true);
    expect(isPrivateAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });

  it("covers variable lookup, pipeline, registry, and redaction fallbacks", async () => {
    expect(interpolate("", ctx)).toBe("");
    expect(interpolate("no vars", ctx)).toBe("no vars");
    expect(interpolate("{{ host }}/x", ctx)).toBe("example.test/x");
    expect(interpolate("keep {{}} and {{a}b}}", ctx)).toBe("keep {{}} and {{a}b}}");
    expect(interpolate("open {{host", ctx)).toBe("open {{host");
    expect(interpolate("{{secret:TOKEN}}", ctx)).toBe("secret-value");
    expect(interpolate("{{TOKEN}}", ctx)).toBe("secret-value");
    expect(lookup("EMPTY", ctx)).toBe("");
    expect(lookup("missing", ctx)).toBeUndefined();
    expect(() => interpolate("{{missing}}", { ...ctx, strictVars: true })).toThrow(/Missing/);

    const seen: number[] = [];
    await runPipeline({ seen }, [
      async (state, next) => {
        state.seen.push(1);
        await next();
      },
      async (state) => {
        state.seen.push(2);
      },
    ]);
    expect(seen).toEqual([1, 2]);
    await expect(
      runPipeline({}, [
        async (_ctx, next) => {
          await next();
          await next();
        },
      ]),
    ).rejects.toThrow(/twice/);

    importerRegistry.register("demo", () => undefined);
    expect(importerRegistry.get("demo")).toBeTypeOf("function");
    expect(importerRegistry.list().some((item) => item.id === "demo")).toBe(true);

    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(redactUnknown(circular, ["secret-value"])).toBe(circular);
    expect(redactUnknown(4, ["secret-value"])).toBe(4);
    expect(redactUnknown(null)).toBeNull();
  });

  it("covers protocol and runner error paths", async () => {
    await expect(runGrpc({ method: "POST", url: "127.0.0.1:1" }, "127.0.0.1:1", ".", Date.now())).rejects.toThrow(/grpc.service/);
    await expect(inspectGrpc({ collectionDir: "." })).rejects.toThrow(/proto file|reflection/i);
    await expect(inspectGrpc({ useReflection: true, collectionDir: ".", target: "" })).rejects.toThrow(/reflection|address|proto/i);

    const sse = await startMockServer({
      handler: (_req, res) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("event: tick\ndata: one\n\n");
        res.write("data: two\n\n");
        res.end();
      },
    });
    const hanging = await startMockServer({
      handler: (_req, res) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("event: tick\ndata: one\n\n");
      },
    });
    try {
      const result = await runSse({ method: "GET", url: sse.url, sse: { maxEvents: 2, waitMs: 2000 } }, sse.url, {}, Date.now());
      expect(result.status).toBe(200);
      const controller = new AbortController();
      const pending = runSse({ method: "GET", url: hanging.url, sse: { maxEvents: 5, waitMs: 5000 } }, hanging.url, {}, Date.now(), controller.signal);
      setTimeout(() => controller.abort(), 30);
      await expect(pending).rejects.toThrow(/cancel/i);
    } finally {
      await sse.close();
      await hanging.close();
    }

    const server = await startMockServer();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "run-env-"));
    fs.mkdirSync(path.join(dir, "environments"));
    fs.mkdirSync(path.join(dir, "nested"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), `kind: collection\nname: C\nversion: 1\nbaseUrl: ${server.url}\n`);
    fs.writeFileSync(path.join(dir, "environments", "local.yaml"), "kind: environment\nname: local\nvariables:\n  who: qa\nsecrets:\n  - TOKEN\n");
    fs.writeFileSync(path.join(dir, "nested", "folder.yaml"), "kind: folder\nname: Nested\n");
    fs.writeFileSync(path.join(dir, "nested", "one.x360.yaml"), "kind: request\nname: One\nrequest:\n  method: GET\n  url: /echo\n");
    try {
      await expect(runCollection({ collectionDir: dir, envName: "missing" })).rejects.toThrow(/not found/);
      const summary = await runCollection({
        collectionDir: dir,
        envName: "local",
        folderFilter: "nested",
        dotenvPath: path.join(dir, "missing.env"),
      });
      expect(summary.total).toBe(1);
    } finally {
      await server.close();
    }

    const badKind = fs.mkdtempSync(path.join(os.tmpdir(), "kind-"));
    fs.writeFileSync(path.join(badKind, "x360.collection.yaml"), "kind: request\nname: nope\n");
    expect(() => loadCollection(badKind)).toThrow(/not a collection/);
    fs.mkdirSync(path.join(dir, "plain"));
    fs.writeFileSync(path.join(dir, "nested", "x360.folder.yaml"), "kind: folder\n");
    expect(loadCollection(dir).folders.some((folder) => folder.relativePath === "nested")).toBe(true);
    expect(findCollections(path.join(os.tmpdir(), "missing-x360-root-" + Date.now()))).toEqual([]);

    const protoDir = fs.mkdtempSync(path.join(os.tmpdir(), "proto-"));
    const proto = path.join(protoDir, "shapes.proto");
    fs.writeFileSync(
      proto,
      `syntax = "proto3";
package shapes;
enum Color { RED = 0; BLUE = 1; }
message Inner { string name = 1; }
message Outer { repeated string tags = 1; Inner inner = 2; Color color = 3; bool ok = 4; int32 n = 5; bytes raw = 6; }
service Shapes { rpc Get (Outer) returns (Outer); }
`,
    );
    const catalog = await inspectGrpc({ protoPath: proto, collectionDir: protoDir });
    expect(catalog[0]?.methods[0]?.template).toContain("tags");

    await expect(assertPublicUrl("http://metadata.google.internal/")).rejects.toThrow(/SSRF/);
    await expect(assertPublicUrl("http://foo.localhost/")).rejects.toThrow(/SSRF/);
    await expect(assertPublicUrl("http://svc.internal/")).rejects.toThrow(/SSRF/);
    await assertPublicUrl("http://127.0.0.1/");
    await assertPublicUrl("https://example.com/");
  });
});

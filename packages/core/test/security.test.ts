import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createRequestFacade, runScript } from "../src/script/sandbox.js";
import { luhnValid, redactText } from "../src/security/redact.js";
import { safeJoin, safeMerge } from "../src/security/paths.js";
import { assertPublicUrl, isPrivateAddress } from "../src/security/ssrf.js";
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
    expect(protocolRegistry.get("grpc")?.supported).toBe(false);
  });
});

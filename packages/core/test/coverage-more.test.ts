import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { errorCatalog, explainError } from "../src/errors.js";
import { buildDigestHeader } from "../src/http/digest.js";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { runCollection } from "../src/runner/run.js";
import { createRequestFacade, runScript } from "../src/script/sandbox.js";
import { assertInside, safeFileName } from "../src/security/paths.js";
import { redactHeaders, redactText } from "../src/security/redact.js";
import { assertPublicUrl } from "../src/security/ssrf.js";
import { interpolateRecord } from "../src/vars/resolve.js";
import { startMockServer } from "./helpers/mock-server.js";

const ctx = { vars: { host: "example.test" }, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("additional coverage", () => {
  it("completes digest auth and records a timeline", async () => {
    const server = await startMockServer({
      handler: (req, res) => {
        if (!String(req.headers.authorization || "").startsWith("Digest ")) {
          res.statusCode = 401;
          res.setHeader("www-authenticate", 'Digest realm="r", nonce="abc", qop="auth"');
          res.end("no");
          return;
        }
        res.end("ok");
      },
    });
    try {
      const prepared = await prepareRequest(
        { method: "GET", url: `${server.url}/digest`, auth: { type: "digest", username: "user", password: "passwd" } },
        ctx,
        {},
        ".",
      );
      const response = await sendPrepared(prepared, { cookies: false });
      expect(response.status).toBe(200);
      expect(response.timeline?.resolvedUrl).toContain("/digest");
      expect(buildDigestHeader('Digest realm="r", nonce="n"', "GET", `${server.url}/digest`, "user", "passwd")).toContain("Digest ");
      expect(buildDigestHeader('Digest realm="r", nonce="n", algorithm=SHA-256', "GET", `${server.url}/digest`, "user", "passwd")).toContain("algorithm=SHA-256");
      expect(buildDigestHeader("Basic x", "GET", server.url, "u", "p")).toBeUndefined();
    } finally {
      await server.close();
    }
  });

  it("covers helper branches used by troubleshooting and redaction", async () => {
    expect(errorCatalog().length).toBeGreaterThan(5);
    expect(explainError(new Error("connection refused")).code).toBe("X360_CONN_REFUSED");
    expect(explainError(new Error("certificate expired")).message).toContain("secure");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cov-"));
    expect(assertInside(root, path.join(root, "a.yaml"))).toContain("a.yaml");
    expect(safeFileName("My Request")).toBe("My-Request");
    expect(() => safeFileName("...")).toThrow(/unsafe/);
    expect(redactText("token", [], [{ name: "x", pattern: "token" }])).toBe("***");
    expect(redactHeaders({ Authorization: "Bearer abc", Accept: "json" }).Authorization).toBe("***");
    expect(interpolateRecord({ url: "https://{{host}}" }, ctx).url).toContain("example.test");
    await expect(assertPublicUrl("not a url")).rejects.toThrow(/SSRF/);
    await expect(assertPublicUrl("ftp://example.com")).rejects.toThrow(/SSRF/);
    await assertPublicUrl("https://example.com");

    const runtime = {
      req: createRequestFacade({ method: "GET", url: "/" }),
      vars: {} as Record<string, string>,
      logs: [] as string[],
      tests: [] as Array<{ name: string; passed: boolean; error?: string }>,
    };
    runtime.req.setBody("plain");
    await runScript("req.setBody('raw-text'); req.setMethod('POST'); console.error('e');", runtime);
    expect(runtime.req.getMethod()).toBe("POST");
    await expect(runScript("missing()", runtime)).rejects.toThrow(/Script error/);
    await expect(runScript("1", runtime, { allowNetwork: true })).rejects.toThrow(/Script error/);
  });

  it("honors disabled scripts, history limits, and cancellation", async () => {
    const server = await startMockServer();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "run-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), `kind: collection\nname: C\nversion: 1\nbaseUrl: ${server.url}\n`);
    fs.writeFileSync(
      path.join(dir, "one.x360.yaml"),
      "kind: request\nname: One\nrequest:\n  method: GET\n  url: /echo\nscripts:\n  pre: x360.setVar('a','1')\ntests:\n  - name: ok\n    expression: res.status === 200\n",
    );
    try {
      const summary = await runCollection({ collectionDir: dir, scriptsEnabled: false, historyLimit: 1 });
      expect(summary.passed).toBe(1);
      expect(summary.results[0].logs.join(" ")).toContain("Restricted Mode");
      const controller = new AbortController();
      controller.abort();
      const cancelled = await runCollection({ collectionDir: dir, signal: controller.signal, history: false });
      expect(cancelled.results.length).toBe(0);
    } finally {
      await server.close();
    }
  });
});

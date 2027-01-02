import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/cli.js";
import { runDoctor } from "../src/doctor.js";
import { checkLicense, decodeLicenseToken } from "../src/license.js";
import { handleMcpMessage, startMcpServer } from "../src/mcp.js";
import { startMockServer } from "../../core/test/helpers/mock-server.js";
import { clearCiMarkers } from "./local-env.js";

describe("CLI coverage for Vitest 4", () => {
  it("prints verbose and debug output and rejects a bad env-var", async () => {
    clearCiMarkers();
    const server = await startMockServer();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-verbose-"));
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "cli-verbose-out-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), `kind: collection\nname: V\nversion: 1\nbaseUrl: ${server.url}\n`);
    fs.writeFileSync(
      path.join(dir, "ok.x360.yaml"),
      "kind: request\nname: Ok\nrequest:\n  method: GET\n  url: /echo\ntests:\n  - name: ok\n    expression: res.status === 200\n",
    );
    try {
      expect(await runCli(["node", "x360-rover", "run", dir, "--verbose", "--debug", "--reporter", "json", "--out", out, "--no-history", "--timeout", "5000", "--retry", "0", "--delay", "0", "--parallel", "1", "--max-redirects", "3"])).toBe(0);
      fs.writeFileSync(
        path.join(dir, "bad.x360.yaml"),
        "kind: request\nname: Bad\nrequest:\n  method: GET\n  url: /missing\ntests:\n  - name: ok\n    expression: res.status === 200\n",
      );
      expect(await runCli(["node", "x360-rover", "run", dir, "--reporter", "console", "--out", out])).toBe(1);
      expect(await runCli(["node", "x360-rover", "run", path.join(dir, "does-not-exist")])).toBe(1);
      await expect(runCli(["node", "x360-rover", "run", dir, "--env-var", "nopath"])).rejects.toThrow(/KEY=VALUE/);
      expect(await runCli(["node", "x360-rover", "import", "unknown", dir, path.join(dir, "out")])).toBe(1);
    } finally {
      await server.close();
    }
  });

  it("covers MCP initialize, notifications, and unknown tools", async () => {
    expect(await handleMcpMessage({ method: "notifications/initialized" })).toBeUndefined();
    expect(await handleMcpMessage({ id: 1 })).toBeUndefined();
    const init = (await handleMcpMessage({ id: 2, method: "initialize" })) as { result: { serverInfo: { version: string } } };
    expect(init.result.serverInfo.version).toBe("1.3.2");
    const listed = (await handleMcpMessage({ id: 8, method: "tools/list" })) as { result: { tools: Array<{ name: string; description: string }> } };
    expect(JSON.stringify(listed)).not.toMatch(/passphrase/i);
    const workflowDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-wf-"));
    fs.writeFileSync(path.join(workflowDir, "x360.collection.yaml"), "kind: collection\nname: W\nversion: 1\nbaseUrl: http://127.0.0.1:9\n");
    fs.writeFileSync(
      path.join(workflowDir, "ping.x360.yaml"),
      "kind: request\nname: Ping\nrequest:\n  method: GET\n  url: /ping\n",
    );
    fs.writeFileSync(
      path.join(workflowDir, "x360.workflow.yaml"),
      "kind: workflow\nname: Preview\nsteps:\n  - name: Ping\n    request: ping.x360.yaml\n",
    );
    const preview = (await handleMcpMessage({
      id: 11,
      method: "tools/call",
      params: { name: "run_workflow", arguments: { collection: workflowDir } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(preview.result.content[0]?.text).toContain("confirmOnce");
    expect(preview.result.content[0]?.text).toContain("Ping");
    expect(preview.result.content[0]?.text).toContain("127.0.0.1:9");
    process.env.X360_CLIENT_CERT_PASSPHRASE = "mcp-passphrase-secret";
    const mcpRun = (await handleMcpMessage({
      id: 10,
      method: "tools/call",
      params: { name: "list_collections", arguments: { root: os.tmpdir() } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(JSON.stringify(mcpRun)).not.toContain("mcp-passphrase-secret");
    delete process.env.X360_CLIENT_CERT_PASSPHRASE;
    const unknown = (await handleMcpMessage({
      id: 3,
      method: "tools/call",
      params: { name: "nope", arguments: {} },
    })) as { error: { code: number } };
    expect(unknown.error.code).toBe(-32000);
    const badImport = (await handleMcpMessage({
      id: 4,
      method: "tools/call",
      params: { name: "import_collection", arguments: { format: "curl", source: ".", dest: "." } },
    })) as { error: { message: string } };
    expect(badImport.error.message).toContain("Unknown format");

    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const originalIn = process.stdin;
    const originalOut = process.stdout;
    Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
    Object.defineProperty(process, "stdout", { value: stdout, configurable: true });
    try {
      const done = startMcpServer();
      stdin.write(`${JSON.stringify({ id: 9, method: "ping" })}\n`);
      stdin.write("\n");
      stdin.write("not-json\n");
      stdin.end();
      await done;
    } finally {
      Object.defineProperty(process, "stdin", { value: originalIn, configurable: true });
      Object.defineProperty(process, "stdout", { value: originalOut, configurable: true });
    }
  });

  it("reports doctor failures and license grace", async () => {
    const missing = await runDoctor(path.join(os.tmpdir(), "x360-missing-collection"));
    expect(missing).toBe(1);
    const grace = checkLicense({ env: { CI: "true", X360_LICENSE_GRACE: "eval" } });
    expect(grace.ok).toBe(true);
    expect(grace.grace).toBe(true);
    expect(() => decodeLicenseToken("not-a-license")).toThrow(/format/);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    try {
      expect(await runDoctor(path.join(os.tmpdir(), "x360-missing-collection"))).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
    const previous = process.env.HTTPS_PROXY;
    process.env.HTTPS_PROXY = "http://user:pass@proxy.test:8080";
    process.env.NODE_EXTRA_CA_CERTS = path.join(os.tmpdir(), "missing-ca.pem");
    try {
      const code = await runDoctor();
      expect(code).toBeGreaterThanOrEqual(0);
    } finally {
      if (previous === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = previous;
      delete process.env.NODE_EXTRA_CA_CERTS;
    }
  });
});

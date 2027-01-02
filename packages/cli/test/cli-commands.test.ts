import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { localEnv } from "./local-env.js";

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");

function run(args: string[], env: NodeJS.ProcessEnv = {}, input?: string) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: localEnv(env),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      stdout += String(c);
    });
    child.stderr.on("data", (c) => {
      stderr += String(c);
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    if (input) {
      child.stdin.write(input);
      child.stdin.end();
    }
  });
}

describe("CLI commands and UX", () => {
  it("prints help and version", async () => {
    const help = await run(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("x360-rover");
    const runHelp = await run(["run", "--help"]);
    expect(runHelp.stdout).toContain("Prefer X360_CLIENT_CERT_PASSPHRASE");
    expect(runHelp.stdout).toContain("shell history");
    const version = await run(["--version"]);
    expect(version.stdout).toContain("1.3.2");
  });

  it("does not print a client certificate passphrase", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-pass-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: pass\nversion: 1\nbaseUrl: http://127.0.0.1:9\n");
    fs.writeFileSync(path.join(dir, "one.x360.yaml"), "kind: request\nname: One\nrequest:\n  method: GET\n  url: /\n");
    const secret = "cli-passphrase-secret";
    const result = await run(["run", dir, "--passphrase", secret, "--verbose", "--debug", "--reporter", "json", "--reporter", "console", "--out", path.join(dir, "reports"), "--no-history", "--timeout", "1000"]);
    expect(`${result.stdout}\n${result.stderr}`).not.toContain(secret);
    const report = fs.readFileSync(path.join(dir, "reports", "x360-report.json"), "utf8");
    expect(report).not.toContain(secret);
  });

  it("inits a collection, imports curl, and writes a snippet", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-init-"));
    const created = await run(["init", dir]);
    expect(created.status).toBe(0);
    expect(fs.existsSync(path.join(dir, "x360.collection.yaml"))).toBe(true);

    const curlFile = path.join(dir, "req.curl");
    fs.writeFileSync(curlFile, "curl https://example.test/get -H 'Accept: application/json'");
    const imported = path.join(dir, "imported");
    const imp = await run(["import", "curl", curlFile, imported]);
    expect(imp.status).toBe(0);
    const snippet = await run(["snippet", path.join(imported, "imported-curl.x360.yaml")]);
    expect(snippet.stdout).toContain("curl");
  });

  it("fails clearly for a missing collection and unknown import format", async () => {
    const missing = await run(["run", path.join(os.tmpdir(), "does-not-exist-x360")]);
    expect(missing.status).toBe(1);
    expect(missing.stderr + missing.stdout).toMatch(/missing|Not an X360|ENOENT/i);
    const bad = await run(["import", "nope", "a", "b"]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("Unknown import format");
  });

  it("rejects a bad --env-var and missing environment", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-env-"));
    await run(["init", dir]);
    const badVar = await run(["run", dir, "--env-var", "NOVALUE"]);
    expect(badVar.status).toBe(1);
    const missingEnv = await run(["run", dir, "--env", "nope"]);
    expect(missingEnv.status).toBe(1);
    expect(missingEnv.stderr).toMatch(/Environment "nope" not found/);
  });

  it("serves MCP initialize and tools/list", async () => {
    const init = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n";
    const list = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n";
    const result = await run(["mcp"], {}, init + list);
    expect(result.stdout).toContain("x360-rover");
    expect(result.stdout).toContain("list_collections");
  });
});

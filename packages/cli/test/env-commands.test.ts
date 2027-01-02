import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { handleMcpMessage } from "../src/mcp.js";
import { runCli } from "../src/cli.js";
import { localEnv } from "./local-env.js";

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");

function run(args: string[]) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: localEnv(),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("CLI environment commands", () => {
  it("lists, creates, sets, shows, and unsets variables without printing secrets", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-cli-env-"));
    fs.mkdirSync(path.join(dir, "environments"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: C\nversion: 1\n");
    expect((await run(["env", "create", dir, "local"])).status).toBe(0);
    expect((await run(["env", "set", dir, "local", "baseUrl", "https://example.test"])).status).toBe(0);
    expect((await run(["env", "set", dir, "local", "API_TOKEN", "--secret"])).status).toBe(0);
    const listed = await run(["env", "list", dir]);
    expect(listed.stdout).toContain("local");
    const shown = await run(["env", "show", dir, "local"]);
    expect(shown.stdout).toContain("baseUrl=https://example.test");
    expect(shown.stdout).toContain("API_TOKEN=***");
    expect(shown.stdout).not.toContain("secret-value");
    const yaml = fs.readFileSync(path.join(dir, "environments", "local.yaml"), "utf8");
    expect(yaml).not.toContain("secret-value");
    expect((await run(["env", "unset", dir, "local", "baseUrl"])).status).toBe(0);
    expect((await run(["env", "show", dir, "local"])).stdout).not.toContain("baseUrl=");
  }, 30000);

  it("runs environment commands in process for coverage", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-cli-env-unit-"));
    fs.mkdirSync(path.join(dir, "environments"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: C\nversion: 1\n");
    expect(await runCli(["node", "x360-rover", "env", "create", dir, "local"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "set", dir, "local", "baseUrl", "https://example.test", "--description", "API"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "set", dir, "local", "API_TOKEN", "--secret"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "list", dir])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "show", dir, "local"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "unset", dir, "local", "baseUrl"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "env", "set", dir, "local", "missing"])).toBe(1);
  });

  it("exposes environment tools over MCP without secret values", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-mcp-env-"));
    fs.mkdirSync(path.join(dir, "environments"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: C\nversion: 1\n");
    const created = (await handleMcpMessage({
      id: 1,
      method: "tools/call",
      params: { name: "create_environment", arguments: { collection: dir, name: "local" } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(created.result.content[0].text).toContain("local");
    await handleMcpMessage({
      id: 2,
      method: "tools/call",
      params: {
        name: "update_environment_variable",
        arguments: { collection: dir, environment: "local", name: "API_TOKEN", secret: true, value: "should-not-stick" },
      },
    });
    const listed = (await handleMcpMessage({
      id: 3,
      method: "tools/call",
      params: { name: "list_environments", arguments: { collection: dir } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(listed.result.content[0].text).toContain("API_TOKEN");
    expect(listed.result.content[0].text).not.toContain("should-not-stick");
  });
});

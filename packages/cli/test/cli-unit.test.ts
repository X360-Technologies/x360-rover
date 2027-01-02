import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { handleMcpMessage } from "../src/mcp.js";
import { runCli } from "../src/cli.js";
import { checkLicense, decodeLicenseToken } from "../src/license.js";
import { startMockServer } from "../../core/test/helpers/mock-server.js";
import { clearCiMarkers } from "./local-env.js";

describe("CLI in-process coverage", () => {
  it("runs init, snippet, import, license, and a local collection", async () => {
    clearCiMarkers();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-unit-"));
    expect(await runCli(["node", "x360-rover", "init", dir])).toBe(0);
    fs.rmSync(path.join(dir, "get-posts.x360.yaml"));

    const server = await startMockServer();
    fs.writeFileSync(
      path.join(dir, "x360.collection.yaml"),
      `kind: collection\nname: Unit\nversion: 1\nbaseUrl: ${server.url}\n`,
    );
    fs.writeFileSync(
      path.join(dir, "echo.x360.yaml"),
      "kind: request\nname: Echo\nrequest:\n  method: GET\n  url: /echo\ntests:\n  - name: ok\n    expression: res.status === 200\n",
    );
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "cli-out-"));
    expect(await runCli(["node", "x360-rover", "run", dir, "--reporter", "json", "--reporter", "junit", "--out", out])).toBe(0);

    const curl = path.join(dir, "one.curl");
    fs.writeFileSync(curl, "curl https://example.test/x");
    const imported = path.join(dir, "from-curl");
    expect(await runCli(["node", "x360-rover", "import", "curl", curl, imported])).toBe(0);
    expect(await runCli(["node", "x360-rover", "snippet", path.join(imported, "imported-curl.x360.yaml")])).toBe(0);
    expect(await runCli(["node", "x360-rover", "license"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "run", dir, "--request", "Echo", "--verbose", "--debug", "--reporter", "console"])).toBe(0);
    expect(await runCli(["node", "x360-rover", "doctor", dir])).toBe(0);
    const broken = fs.mkdtempSync(path.join(os.tmpdir(), "cli-broken-"));
    fs.writeFileSync(path.join(broken, "x360.collection.yaml"), "kind: collection\nname: [broken\n");
    expect(await runCli(["node", "x360-rover", "doctor", broken])).toBe(1);
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "cli-empty-"));
    const previous = process.cwd();
    process.chdir(empty);
    try {
      expect(await runCli(["node", "x360-rover", "doctor"])).toBe(1);
    } finally {
      process.chdir(previous);
    }
    await server.close();
  });

  it("covers MCP tool calls", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: M\nversion: 1\n");
    fs.writeFileSync(
      path.join(dir, "a.x360.yaml"),
      "kind: request\nname: A\nrequest:\n  method: GET\n  url: https://example.test\n",
    );
    const listed = (await handleMcpMessage({ id: 1, method: "tools/list" })) as { result: { tools: unknown[] } };
    expect(listed.result.tools.length).toBeGreaterThan(3);
    const collections = (await handleMcpMessage({
      id: 2,
      method: "tools/call",
      params: { name: "list_collections", arguments: { root: dir } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(collections.result.content[0].text.replaceAll("\\\\", "/")).toContain(dir.replaceAll("\\", "/"));
    const requests = (await handleMcpMessage({
      id: 3,
      method: "tools/call",
      params: { name: "list_requests", arguments: { collection: dir } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(requests.result.content[0].text).toContain("A");
    const curl = (await handleMcpMessage({
      id: 4,
      method: "tools/call",
      params: { name: "request_from_curl", arguments: { curl: "curl https://example.test" } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(curl.result.content[0].text).toContain("example.test");
    expect(await handleMcpMessage({ id: 5, method: "ping" })).toMatchObject({ result: {} });
    expect(((await handleMcpMessage({ id: 6, method: "nope" })) as { error: { code: number } }).error.code).toBe(-32601);

    const server = await startMockServer();
    fs.writeFileSync(
      path.join(dir, "x360.collection.yaml"),
      `kind: collection\nname: M\nversion: 1\nbaseUrl: ${server.url}\n`,
    );
    fs.writeFileSync(
      path.join(dir, "a.x360.yaml"),
      "kind: request\nname: A\nrequest:\n  method: GET\n  url: /echo\ntests:\n  - name: ok\n    expression: res.status === 200\n",
    );
    const ran = (await handleMcpMessage({
      id: 7,
      method: "tools/call",
      params: { name: "run_collection", arguments: { collection: dir } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(ran.result.content[0].text).toContain("passed");
    const wrote = (await handleMcpMessage({
      id: 8,
      method: "tools/call",
      params: {
        name: "upsert_request",
        arguments: {
          filePath: path.join(dir, "b.x360.yaml"),
          request: { kind: "request", name: "B", request: { method: "GET", url: "/echo" } },
        },
      },
    })) as { result: { content: Array<{ text: string }> } };
    expect(wrote.result.content[0].text).toContain("Wrote");
    const imported = (await handleMcpMessage({
      id: 9,
      method: "tools/call",
      params: { name: "import_collection", arguments: { format: "openapi", source: path.join(dir, "missing.json"), dest: path.join(dir, "out") } },
    })) as { error?: { code: number } };
    expect(imported.error?.code).toBe(-32000);
    await server.close();
  });

  it("runs with env-var overrides and reports a failed collection", async () => {
    clearCiMarkers();
    const server = await startMockServer();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-fail-"));
    fs.writeFileSync(
      path.join(dir, "x360.collection.yaml"),
      `kind: collection\nname: Fail\nversion: 1\nbaseUrl: ${server.url}\n`,
    );
    fs.writeFileSync(
      path.join(dir, "bad.x360.yaml"),
      "kind: request\nname: Bad\nrequest:\n  method: GET\n  url: /nope\ntests:\n  - name: ok\n    expression: res.status === 200\n",
    );
    expect(await runCli(["node", "x360-rover", "run", dir, "--env-var", "who=qa", "--reporter", "console"])).toBe(1);
    await server.close();
  });

  it("covers remaining import formats, snippet errors, and MCP import", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-imp-"));
    const bru = path.join(dir, "bru");
    fs.mkdirSync(bru);
    fs.writeFileSync(path.join(bru, "bruno.json"), JSON.stringify({ name: "B" }));
    fs.writeFileSync(path.join(bru, "get.bru"), "meta {\n  name: Get\n  seq: 1\n}\n\nget {\n  url: /x\n  body: none\n  auth: none\n}\n");
    expect(await runCli(["node", "x360-rover", "import", "bruno", bru, path.join(dir, "from-bru")])).toBe(0);
    const pm = path.join(dir, "pm.json");
    fs.writeFileSync(pm, JSON.stringify({ info: { name: "P" }, item: [{ name: "G", request: { method: "GET", url: "https://example.test" } }] }));
    expect(await runCli(["node", "x360-rover", "import", "postman", pm, path.join(dir, "from-pm")])).toBe(0);
    const oa = path.join(dir, "oa.yaml");
    fs.writeFileSync(oa, "openapi: 3.0.0\ninfo:\n  title: O\npaths:\n  /x:\n    get:\n      summary: X\n");
    expect(await runCli(["node", "x360-rover", "import", "openapi", oa, path.join(dir, "from-oa")])).toBe(0);
    expect(await runCli(["node", "x360-rover", "snippet", path.join(dir, "from-bru", "get.x360.yaml"), "--lang", "python"])).toBe(1);

    const imported = (await handleMcpMessage({
      id: 9,
      method: "tools/call",
      params: { name: "import_collection", arguments: { format: "bruno", source: bru, dest: path.join(dir, "mcp-bru") } },
    })) as { result: { content: Array<{ text: string }> } };
    expect(imported.result.content[0].text).toContain("Imported");
    const bad = (await handleMcpMessage({
      id: 10,
      method: "tools/call",
      params: { name: "nope", arguments: {} },
    })) as { error: { message: string } };
    expect(bad.error.message).toMatch(/Unknown tool/);
    expect(checkLicense({ env: { CI: "true" }, licenseKey: "bad" }).ok).toBe(false);
    expect(() => decodeLicenseToken("x")).toThrow();
  });
});

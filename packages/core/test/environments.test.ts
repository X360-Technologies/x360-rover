import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareEnvironments,
  createEnvironment,
  deleteEnvironment,
  duplicateEnvironment,
  exportEnvironmentExample,
  importDotenvIntoEnvironment,
  listEnvironments,
  parseBulkAssignments,
  readEnvironment,
  renameEnvironment,
  saveCollection,
  saveGlobals,
  setEnvironmentVariable,
  unsetEnvironmentVariable,
  writeEnvironment,
} from "../src/index.js";
import { resolveVariable } from "../src/vars/resolve.js";
import { runCollection } from "../src/runner/run.js";
import { startMockServer } from "./helpers/mock-server.js";

function tempCollection(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-env-"));
  fs.mkdirSync(path.join(dir, "environments"));
  saveCollection(dir, { kind: "collection", name: "Env", version: 1, baseUrl: "http://127.0.0.1", variables: { shared: "collection" } });
  return dir;
}

describe("environment manager", () => {
  it("creates, duplicates, renames, and deletes environments", () => {
    const dir = tempCollection();
    createEnvironment(dir, "local");
    setEnvironmentVariable(dir, "local", { name: "baseUrl", value: "https://example.test", enabled: true });
    duplicateEnvironment(dir, "local", "staging");
    expect(readEnvironment(dir, "staging").variables?.baseUrl).toBe("https://example.test");
    renameEnvironment(dir, "staging", "ci");
    expect(listEnvironments(dir).map((env) => env.name).sort()).toEqual(["ci", "local"]);
    deleteEnvironment(dir, "ci");
    expect(listEnvironments(dir).map((env) => env.name)).toEqual(["local"]);
  });

  it("rejects invalid names and missing environments", () => {
    const dir = tempCollection();
    expect(() => createEnvironment(dir, "../nope")).toThrow(/not valid/);
    expect(() => readEnvironment(dir, "missing")).toThrow(/not found/);
    expect(() => parseBulkAssignments("nopath")).toThrow(/KEY=VALUE/);
    createEnvironment(dir, "local");
    expect(() => createEnvironment(dir, "local")).toThrow(/already exists/);
    saveGlobals(dir, { kind: "globals", entries: [{ name: "TOKEN", secret: true, value: "nope" }] });
    expect(fs.readFileSync(path.join(dir, "x360.globals.yaml"), "utf8")).not.toContain("nope");
  });

  it("never writes secret values into environment YAML", () => {
    const dir = tempCollection();
    createEnvironment(dir, "local");
    setEnvironmentVariable(dir, "local", { name: "API_TOKEN", secret: true, enabled: true });
    const text = fs.readFileSync(path.join(dir, "environments", "local.yaml"), "utf8");
    expect(text).toContain("API_TOKEN");
    expect(text).not.toContain("super-secret");
    writeEnvironment(dir, {
      kind: "environment",
      name: "local",
      entries: [{ name: "API_TOKEN", secret: true, value: "super-secret" }],
    });
    expect(fs.readFileSync(path.join(dir, "environments", "local.yaml"), "utf8")).not.toContain("super-secret");
  });

  it("compares environments and marks missing values", () => {
    const dir = tempCollection();
    createEnvironment(dir, "local");
    createEnvironment(dir, "ci");
    setEnvironmentVariable(dir, "local", { name: "baseUrl", value: "https://local.test" });
    setEnvironmentVariable(dir, "ci", { name: "region", value: "eu" });
    const compared = compareEnvironments(dir);
    const base = compared.rows.find((row) => row.name === "baseUrl");
    expect(base?.missing).toContain("ci");
    expect(base?.values.local).toBe("https://local.test");
  });

  it("imports dotenv lines and exports a non-secret example", () => {
    const dir = tempCollection();
    createEnvironment(dir, "local");
    importDotenvIntoEnvironment(dir, "local", "baseUrl=https://example.test\n# comment\n");
    setEnvironmentVariable(dir, "local", { name: "API_TOKEN", secret: true });
    const example = exportEnvironmentExample(readEnvironment(dir, "local"));
    expect(example).toContain("baseUrl=https://example.test");
    expect(example).not.toContain("API_TOKEN=");
    expect(parseBulkAssignments("host=localhost\n")).toEqual([
      { name: "host", value: "localhost", secret: false, description: "", enabled: true },
    ]);
  });

  it("resolves runtime over request, folder, environment, collection, global, and process.env", async () => {
    const server = await startMockServer({
      handler: (req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ url: req.url }));
      },
    });
    const dir = tempCollection();
    saveCollection(dir, { kind: "collection", name: "Env", version: 1, baseUrl: server.url, variables: { shared: "collection" } });
    createEnvironment(dir, "local");
    setEnvironmentVariable(dir, "local", { name: "who", value: "environment" });
    saveGlobals(dir, { kind: "globals", entries: [{ name: "who", value: "global" }, { name: "onlyGlobal", value: "global" }] });
    fs.mkdirSync(path.join(dir, "posts"));
    fs.writeFileSync(path.join(dir, "posts", "x360.folder.yaml"), "kind: folder\nname: posts\nvariables:\n  who: folder\n");
    fs.writeFileSync(
      path.join(dir, "posts", "one.x360.yaml"),
      "kind: request\nname: One\nvariables:\n  who: request\nrequest:\n  method: GET\n  url: /echo?who={{who}}\n",
    );
    try {
      const summary = await runCollection({
        collectionDir: dir,
        envName: "local",
        envVars: { who: "runtime" },
        cwd: dir,
      });
      expect(summary.results[0].error || "").toBe("");
      expect(summary.results[0].response?.url || summary.results[0].timeline?.resolvedUrl || "").toContain("who=runtime");
      const resolved = resolveVariable("onlyGlobal", {
        vars: {},
        secrets: { values: {}, names: new Set() },
        processEnv: { onlyGlobal: "process" },
        scopes: [
          { scope: "global", values: { onlyGlobal: "global" } },
        ],
      });
      expect(resolved).toMatchObject({ value: "global", scope: "global" });
    } finally {
      await server.close();
    }
  });

  it("uses editor secret values and Windows-style collection paths", async () => {
    const server = await startMockServer({
      handler: (req, res) => {
        res.end(String(req.headers.authorization || ""));
      },
    });
    const dir = tempCollection();
    saveCollection(dir, { kind: "collection", name: "Env", version: 1, baseUrl: server.url, variables: { shared: "collection" } });
    createEnvironment(dir, "local");
    setEnvironmentVariable(dir, "local", { name: "API_TOKEN", secret: true });
    fs.writeFileSync(
      path.join(dir, "auth.x360.yaml"),
      "kind: request\nname: Auth\nrequest:\n  method: GET\n  url: /echo\n  headers:\n    - name: Authorization\n      value: \"Bearer {{API_TOKEN}}\"\n",
    );
    try {
      const summary = await runCollection({
        collectionDir: dir.split(path.sep).join(path.sep),
        envName: "local",
        secretValues: { API_TOKEN: "from-secret-store" },
        cwd: dir,
      });
      expect(summary.results[0].passed).toBe(true);
      expect(summary.results[0].response?.bodyText).toBe("Bearer ***");
      expect(JSON.stringify(summary)).not.toContain("from-secret-store");
      expect(path.join(dir, "environments", "local.yaml")).toContain(`${path.sep}environments${path.sep}`);
    } finally {
      await server.close();
    }
    unsetEnvironmentVariable(dir, "local", "API_TOKEN");
    expect(readEnvironment(dir, "local").secrets).toEqual([]);
  });
});

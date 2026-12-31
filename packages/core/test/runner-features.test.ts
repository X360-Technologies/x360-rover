import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { saveCollection, saveRequest } from "../src/format/yaml.js";
import { runCollection } from "../src/runner/run.js";
import { startMockServer } from "./helpers/mock-server.js";
import { parseCsv } from "../src/data/iterations.js";
import { toCurl } from "../src/snippet/curl.js";
import { assertJsonSchema } from "../src/assert/schema.js";
import { runScript, createRequestFacade } from "../src/script/sandbox.js";

describe("runner features", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    if (close) {
      await close();
      close = undefined;
    }
  });

  it("runs data-driven iterations, schema assertions, snapshots, retries, and history", async () => {
    const server = await startMockServer();
    close = server.close;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-run-"));
    saveCollection(dir, { kind: "collection", name: "Mock", version: 1, baseUrl: server.url });
    saveRequest(path.join(dir, "user.x360.yaml"), {
      kind: "request",
      name: "Get user",
      seq: 1,
      tags: ["smoke"],
      request: { method: "GET", url: "/users/1" },
      tests: [
        { name: "status", expression: "res.status === 200" },
        { name: "shape", schema: { type: "object", required: ["id", "name"] } },
        { name: "snap", snapshot: true },
      ],
    });
    const csv = path.join(dir, "rows.csv");
    fs.writeFileSync(csv, "case\nA\nB\n");
    const summary = await runCollection({
      collectionDir: dir,
      iterationDataPath: csv,
      updateSnapshots: true,
      cwd: dir,
    });
    expect(summary.total).toBe(2);
    expect(summary.failed).toBe(0);
    expect(fs.existsSync(path.join(dir, ".x360", "history.jsonl"))).toBe(true);
  });

  it("parses CSV and generates curl snippets", () => {
    expect(parseCsv("id,name\n1,Ada\n")).toEqual([{ id: "1", name: "Ada" }]);
    const curl = toCurl({
      kind: "request",
      name: "x",
      request: { method: "POST", url: "https://example.test", body: { type: "json", json: '{"a":1}' } },
    });
    expect(curl).toContain("curl");
    expect(curl).toContain("https://example.test");
  });

  it("fails schema assertions with a clear message", () => {
    expect(() => assertJsonSchema({ id: 1 }, { type: "object", required: ["name"] })).toThrow(/JSON Schema/);
  });

  it("times out infinite script loops", async () => {
    const runtime = {
      req: createRequestFacade({ method: "GET", url: "/" }),
      vars: {},
      logs: [],
      tests: [],
    };
    await expect(runScript("while (true) {}", runtime, 50)).rejects.toThrow(/Script error/);
  });
});

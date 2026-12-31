import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCollection, saveCollection, saveRequest } from "../src/format/yaml.js";

describe("collection format", () => {
  it("loads requests, folders, and environments", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-col-"));
    saveCollection(dir, { kind: "collection", name: "Demo", version: 1, baseUrl: "{{baseUrl}}" });
    fs.mkdirSync(path.join(dir, "users"));
    saveRequest(path.join(dir, "users", "get-user.x360.yaml"), {
      kind: "request",
      name: "Get user",
      seq: 1,
      tags: ["smoke"],
      request: { method: "GET", url: "/users/1" },
    });
    fs.mkdirSync(path.join(dir, "environments"));
    fs.writeFileSync(
      path.join(dir, "environments", "ci.yaml"),
      "kind: environment\nname: ci\nvariables:\n  baseUrl: https://example.test\n",
    );

    const loaded = loadCollection(dir);
    expect(loaded.collection.name).toBe("Demo");
    expect(loaded.requests).toHaveLength(1);
    expect(loaded.requests[0].data.tags).toEqual(["smoke"]);
    expect(loaded.environments[0].name).toBe("ci");
    expect(loaded.folders.some((f) => f.relativePath === "users")).toBe(true);
  });
});

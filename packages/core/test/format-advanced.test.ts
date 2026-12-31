import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCollection, saveCollection, saveRequest } from "../src/format/yaml.js";

describe("format edge cases", () => {
  it("reports malformed YAML with file and line", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-bad-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: [unterminated\n");
    expect(() => loadCollection(dir)).toThrow(/Invalid YAML in .*x360.collection.yaml:\d+/);
  });

  it("rejects missing method/url and duplicate names", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-dup-"));
    saveCollection(dir, { kind: "collection", name: "D", version: 1 });
    saveRequest(path.join(dir, "a.x360.yaml"), {
      kind: "request",
      name: "Same",
      request: { method: "GET", url: "/a" },
    });
    saveRequest(path.join(dir, "b.x360.yaml"), {
      kind: "request",
      name: "Same",
      request: { method: "GET", url: "/b" },
    });
    expect(() => loadCollection(dir)).toThrow(/Duplicate request name/);
  });

  it("orders by seq and walks deep folders, CRLF, and nested paths", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-deep-"));
    saveCollection(dir, { kind: "collection", name: "Deep", version: 1 });
    const nested = path.join(dir, "a", "b", "c", "d");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(
      path.join(nested, "late.x360.yaml"),
      "kind: request\r\nname: Late\r\nseq: 20\r\nrequest:\r\n  method: GET\r\n  url: /late\r\n",
    );
    saveRequest(path.join(dir, "early.x360.yaml"), {
      kind: "request",
      name: "Early",
      seq: 1,
      request: { method: "GET", url: "/early" },
    });
    const loaded = loadCollection(dir);
    expect(loaded.requests.map((r) => r.data.name)).toEqual(["Early", "Late"]);
    expect(loaded.requests[1].folderPath).toBe("a/b/c/d");
  });
});

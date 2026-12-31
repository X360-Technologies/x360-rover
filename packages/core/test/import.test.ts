import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bruToRequest, importBruno } from "../src/import/bruno.js";
import { importPostmanCollection } from "../src/import/postman.js";
import { importOpenApi } from "../src/import/openapi.js";
import { loadCollection } from "../src/format/yaml.js";

describe("importers", () => {
  it("parses a Bruno request", () => {
    const bru = `meta {
  name: Get posts
  type: http
  seq: 1
}

get {
  url: {{baseUrl}}/posts
  body: none
  auth: none
}

headers {
  Accept: application/json
}
`;
    const req = bruToRequest(bru, "fallback");
    expect(req.name).toBe("Get posts");
    expect(req.request.method).toBe("GET");
    expect(req.request.url).toBe("{{baseUrl}}/posts");
    expect(req.request.headers?.[0].name).toBe("Accept");
  });

  it("imports a Bruno collection directory", () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "bru-"));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "x360-"));
    fs.writeFileSync(path.join(src, "bruno.json"), JSON.stringify({ name: "Pets" }));
    fs.writeFileSync(
      path.join(src, "list.bru"),
      "meta {\n  name: List\n  seq: 1\n}\n\nget {\n  url: /pets\n  body: none\n  auth: none\n}\n",
    );
    importBruno(src, dest);
    const loaded = loadCollection(dest);
    expect(loaded.collection.name).toBe("Pets");
    expect(loaded.requests).toHaveLength(1);
  });

  it("imports a Postman v2.1 collection", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-"));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "x360-"));
    const file = path.join(dir, "collection.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        info: { name: "Postman Demo" },
        item: [
          {
            name: "Get",
            request: { method: "GET", url: "https://example.test/get" },
          },
        ],
      }),
    );
    importPostmanCollection(file, dest);
    const loaded = loadCollection(dest);
    expect(loaded.collection.name).toBe("Postman Demo");
    expect(loaded.requests[0].data.request.url).toContain("example.test");
  });

  it("imports OpenAPI 3 paths", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-"));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "x360-"));
    const file = path.join(dir, "openapi.yaml");
    fs.writeFileSync(
      file,
      `openapi: 3.0.0
info:
  title: Pets API
servers:
  - url: https://api.example.test
paths:
  /pets:
    get:
      summary: List pets
      tags: [pets]
`,
    );
    importOpenApi(file, dest);
    const loaded = loadCollection(dest);
    expect(loaded.collection.baseUrl).toBe("https://api.example.test");
    expect(loaded.requests[0].data.request.method).toBe("GET");
  });
});

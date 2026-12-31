import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importBruno } from "../src/import/bruno.js";
import { importPostmanCollection } from "../src/import/postman.js";
import { importOpenApi } from "../src/import/openapi.js";
import { loadCollection } from "../src/format/yaml.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

describe("real-world importer fixtures", () => {
  it("imports Postman v2.1 folders, auth, scripts, and variables", () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "pm-fix-"));
    importPostmanCollection(path.join(fixtures, "postman-collection.json"), dest);
    const loaded = loadCollection(dest);
    expect(loaded.collection.variables?.baseUrl).toBe("https://example.test");
    expect(loaded.requests[0].data.scripts?.pre).toContain("pre");
    expect(loaded.requests[0].folderPath).toBe("Users");
  });

  it("imports a Bruno collection", () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "bru-fix-"));
    importBruno(path.join(fixtures, "bruno"), dest);
    const loaded = loadCollection(dest);
    expect(loaded.collection.name).toBe("Bruno Fixture");
    expect(loaded.requests[0].data.request.auth?.type).toBe("bearer");
  });

  it("imports OpenAPI 3.1 refs and Swagger 2.0", () => {
    const dest31 = fs.mkdtempSync(path.join(os.tmpdir(), "oa31-"));
    importOpenApi(path.join(fixtures, "openapi-3.1.yaml"), dest31);
    const oa = loadCollection(dest31);
    expect(oa.collection.baseUrl).toBe("https://api.example.test/v1");
    expect(oa.requests[0].data.request.params?.[0].name).toBe("limit");

    const dest20 = fs.mkdtempSync(path.join(os.tmpdir(), "sw-"));
    importOpenApi(path.join(fixtures, "swagger-2.0.json"), dest20);
    const sw = loadCollection(dest20);
    expect(sw.collection.baseUrl).toBe("https://api.example.test/v2");
  });
});

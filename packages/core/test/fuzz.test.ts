import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { interpolate } from "../src/vars/resolve.js";
import { parseYamlSafe } from "../src/security/yaml-safe.js";
import { luhnValid, redactText } from "../src/security/redact.js";
import { requestFromCurl } from "../src/import/curl.js";
import { parseBru } from "../src/import/bruno.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { importPostmanCollection } from "../src/import/postman.js";
import { importOpenApi } from "../src/import/openapi.js";
import { parseHttpFile } from "../src/httpfile/parse.js";
import { getByJsonPath, stringifyExtracted } from "../src/vars/jsonpath.js";
import { validateExchange } from "../src/contract/validate.js";
import { importInsomnia } from "../src/import/insomnia.js";
import { loadCollection, saveCollection } from "../src/format/yaml.js";

const ctx = {
  vars: { host: "example.test", path: "v1" },
  secrets: { values: { TOKEN: "secret-value" }, names: new Set(["TOKEN"]) },
  processEnv: {},
};

const runs = { numRuns: 1000, interruptAfterTimeLimit: 30_000, seed: 1_202_003 };
const propertyTimeoutMs = process.platform === "win32" ? 60_000 : 40_000;
const importerRuns = {
  numRuns: process.platform === "win32" ? 150 : 1000,
  interruptAfterTimeLimit: process.platform === "win32" ? 20_000 : 30_000,
  seed: 1_202_017,
};

function ordinary(run: () => void): void {
  try {
    run();
  } catch (err) {
    expect(err).toBeInstanceOf(Error);
  }
}

describe("property tests", () => {
  it("never throws a non-error on arbitrary YAML text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (text) => {
        ordinary(() => {
          parseYamlSafe(text, "fuzz.yaml");
        });
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("loads arbitrary collection YAML without hanging", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzz-yaml-"));
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.string({ maxLength: 300 }), (collection, request) => {
        fs.writeFileSync(path.join(dir, "x360.collection.yaml"), collection);
        fs.writeFileSync(path.join(dir, "a.x360.yaml"), request);
        ordinary(() => {
          loadCollection(dir);
        });
      }),
      { ...runs, numRuns: process.platform === "win32" ? 200 : 1000 },
    );
  }, propertyTimeoutMs);

  it("resolves known variables and leaves unknown ones empty", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.constantFrom("host", "path", "missing"), (prefix, name) => {
        const safePrefix = prefix.replaceAll("{", "").replaceAll("}", "");
        const out = interpolate(`${safePrefix}{{${name}}}`, ctx);
        if (name === "missing") expect(out).toBe(safePrefix);
        else expect(out).toBe(`${safePrefix}${ctx.vars[name as "host" | "path"]}`);
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("redaction removes registered secret values", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 4, maxLength: 24 }).filter((secret) => !secret.includes("*")), (secret) => {
        const redacted = redactText(`before ${secret} after`, [secret]);
        expect(redacted.includes(secret)).toBe(false);
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("detects Luhn card numbers and leaves invalid digit strings", () => {
    fc.assert(
      fc.property(fc.constantFrom("4111111111111111", "4012888888881881"), (pan) => {
        expect(luhnValid(pan)).toBe(true);
        expect(redactText(`card ${pan}`, [])).not.toContain(pan);
      }),
      { numRuns: 1000 },
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{13,16}$/).filter((digits) => !luhnValid(digits)), (digits) => {
        expect(redactText(`id ${digits}`, [])).toContain(digits);
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("parses arbitrary .http text without hanging", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (text) => {
        ordinary(() => {
          parseHttpFile(text);
        });
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("imports arbitrary Postman, Bruno, Insomnia, OpenAPI, Swagger, and curl text", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzz-imp-"));
    const file = path.join(dir, "input.txt");
    const swagger = path.join(dir, "swagger.json");
    fc.assert(
      fc.property(fc.string({ maxLength: 240 }), (text) => {
        fs.writeFileSync(file, text);
        fs.writeFileSync(swagger, text.startsWith("{") ? text : JSON.stringify({ swagger: "2.0", info: { title: text.slice(0, 20) }, paths: {} }));
        for (const run of [
          () => requestFromCurl(text),
          () => parseBru(text),
          () => importPostmanCollection(file, path.join(dir, "pm")),
          () => importOpenApi(file, path.join(dir, "oa")),
          () => importOpenApi(swagger, path.join(dir, "sw")),
          () => importInsomnia(file, path.join(dir, "ins")),
        ]) {
          ordinary(run);
        }
      }),
      importerRuns,
    );
  }, propertyTimeoutMs);

  it("never crashes JSONPath, extract, or contract validation on arbitrary input", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.jsonValue(), (expr, value) => {
        ordinary(() => {
          const extracted = getByJsonPath(value, expr.startsWith("$") ? expr : `$.${expr}`);
          stringifyExtracted(extracted);
        });
        ordinary(() => {
          validateExchange(
            { paths: { "/x": { get: { responses: { "200": { content: { "application/json": { schema: { type: "object" } } } } } } } } },
            { method: "GET", url: "http://x/x" },
            { status: 200, headers: { "content-type": "application/json" }, body: value },
          );
        });
      }),
      runs,
    );
  }, propertyTimeoutMs);

  it("keeps a literal brace before a variable", () => {
    expect(interpolate("{{{host}}}", ctx)).toBe("{example.test}");
  });

  it("round-trips a saved collection", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzz-save-"));
    saveCollection(dir, { kind: "collection", name: "fuzz", version: 1 });
    expect(loadCollection(dir).collection.name).toBe("fuzz");
  });
});

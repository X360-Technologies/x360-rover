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

const ctx = {
  vars: { host: "example.test", path: "v1" },
  secrets: { values: { TOKEN: "secret-value" }, names: new Set(["TOKEN"]) },
  processEnv: {},
};

describe("property tests", () => {
  it("never throws on arbitrary YAML text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (text) => {
        try {
          parseYamlSafe(text, "fuzz.yaml");
        } catch (err) {
          expect(err).toBeInstanceOf(Error);
        }
      }),
      { numRuns: 40 },
    );
  });

  it("resolves known variables and leaves unknown ones empty", () => {
    fc.assert(
      fc.property(fc.constantFrom("host", "path", "missing"), (name) => {
        const out = interpolate(`https://{{${name}}}/x`, ctx);
        if (name === "missing") expect(out).toBe("https:///x");
        else expect(out).toContain(ctx.vars[name as "host" | "path"]);
      }),
      { numRuns: 20 },
    );
  });

  it("redaction removes registered secret values", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 4, maxLength: 24 }).filter((s) => !s.includes("*")), (secret) => {
        const redacted = redactText(`before ${secret} after`, [secret]);
        expect(redacted.includes(secret)).toBe(false);
      }),
      { numRuns: 30 },
    );
  });

  it("detects Luhn card numbers and leaves invalid digit strings", () => {
    fc.assert(
      fc.property(fc.constantFrom("4111111111111111", "4012888888881881"), (pan) => {
        expect(luhnValid(pan)).toBe(true);
        expect(redactText(`card ${pan}`, [])).not.toContain(pan);
      }),
      { numRuns: 10 },
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{13,16}$/).filter((digits) => !luhnValid(digits)), (digits) => {
        expect(redactText(`id ${digits}`, [])).toContain(digits);
      }),
      { numRuns: 20 },
    );
  });

  it("importers only throw ordinary errors on arbitrary text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 180 }), (text) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzz-imp-"));
        const file = path.join(dir, "input.txt");
        fs.writeFileSync(file, text);
        for (const run of [
          () => requestFromCurl(text),
          () => parseBru(text),
          () => importPostmanCollection(file, path.join(dir, "pm")),
          () => importOpenApi(file, path.join(dir, "oa")),
        ]) {
          try {
            run();
          } catch (err) {
            expect(err).toBeInstanceOf(Error);
          }
        }
      }),
      { numRuns: 15 },
    );
  });
});

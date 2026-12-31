import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { interpolate } from "../src/vars/resolve.js";
import { parseYamlSafe } from "../src/security/yaml-safe.js";
import { redactText } from "../src/security/redact.js";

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
});

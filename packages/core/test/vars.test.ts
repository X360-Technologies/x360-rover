import { describe, expect, it } from "vitest";
import { interpolate, maskSecrets } from "../src/vars/resolve.js";
import { getByJsonPath } from "../src/vars/jsonpath.js";
import { parseDotenv } from "../src/vars/dotenv.js";
import { renderConsole, renderHtml, renderJson, renderJUnit } from "../src/reporters/index.js";
import type { RunSummary } from "../src/types.js";

const ctx = {
  vars: { baseUrl: "https://example.test", nested: "{{baseUrl}}/v1", token: "runtime-token" },
  secrets: { values: { API_TOKEN: "super-secret-token" }, names: new Set(["API_TOKEN"]) },
  processEnv: { API_TOKEN: "super-secret-token", HOST: "localhost", token: "env-token" },
};

describe("variable resolution", () => {
  it("interpolates collection variables and nested values", () => {
    expect(interpolate("{{nested}}/users", ctx)).toBe("https://example.test/v1/users");
  });

  it("reads process.env and secret: references", () => {
    expect(interpolate("Bearer {{process.env.API_TOKEN}}", ctx)).toBe("Bearer super-secret-token");
    expect(interpolate("{{secret:API_TOKEN}}", ctx)).toBe("super-secret-token");
  });

  it("prefers runtime/collection vars over process.env", () => {
    expect(interpolate("{{token}}", ctx)).toBe("runtime-token");
  });

  it("returns empty string for missing variables by default", () => {
    expect(interpolate("x={{missing}}", ctx)).toBe("x=");
  });

  it("throws on missing variables in strict mode", () => {
    expect(() => interpolate("{{missing}}", { ...ctx, strictVars: true })).toThrow(/Missing variable/);
  });

  it("detects circular references", () => {
    const circular = {
      ...ctx,
      vars: { a: "{{b}}", b: "{{a}}" },
    };
    expect(() => interpolate("{{a}}", circular)).toThrow(/Circular/);
  });

  it("masks secret values", () => {
    expect(maskSecrets("token=super-secret-token", ["super-secret-token"])).toBe("token=***");
  });
});

describe("secret masking in reporters", () => {
  const summary: RunSummary = {
    collection: "Demo",
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:00:01.000Z",
    durationMs: 10,
    total: 1,
    passed: 0,
    failed: 1,
    skipped: 0,
    results: [
      {
        name: "Secret",
        relativePath: "secret.x360.yaml",
        method: "GET",
        url: "https://example.test/?token=***",
        timeMs: 1,
        passed: false,
        error: "failed with ***",
        assertions: [],
        extracts: {},
        logs: ["saw ***"],
      },
    ],
  };

  it("does not leak secrets in console, json, junit, or html", () => {
    const blob = [renderConsole(summary), renderJson(summary), renderJUnit(summary), renderHtml(summary)].join("\n");
    expect(blob).not.toContain("super-secret-token");
    expect(blob).toContain("***");
  });
});

describe("jsonpath", () => {
  it("reads nested arrays and objects", () => {
    const data = { items: [{ id: 7, name: "a" }] };
    expect(getByJsonPath(data, "$.items[0].id")).toBe(7);
    expect(getByJsonPath([{ id: 1 }], "$[0].id")).toBe(1);
  });
});

describe("dotenv", () => {
  it("parses quoted and unquoted values", () => {
    const parsed = parseDotenv("A=1\nB=\"two\"\n# comment\nC='three'\n");
    expect(parsed).toEqual({ A: "1", B: "two", C: "three" });
  });
});

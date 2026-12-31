import { describe, expect, it } from "vitest";
import { renderHtml, renderJUnit, renderConsole } from "../src/reporters/index.js";
import type { RunSummary } from "../src/types.js";

const summary: RunSummary = {
  collection: "Demo",
  environment: "ci",
  startedAt: "2026-01-01T00:00:00.000Z",
  finishedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  total: 1,
  passed: 0,
  failed: 1,
  skipped: 0,
  results: [
    {
      name: "Get user",
      relativePath: "get-user.x360.yaml",
      method: "GET",
      url: "https://example.test/users/1",
      status: 500,
      timeMs: 12,
      passed: false,
      error: "One or more assertions failed",
      assertions: [{ name: "status is 200", passed: false, error: "expected 500 to equal 200" }],
      extracts: {},
      logs: [],
    },
  ],
};

describe("reporters", () => {
  it("renders console, junit, and html", () => {
    expect(renderConsole(summary)).toContain("FAIL");
    const junit = renderJUnit(summary);
    expect(junit).toContain("<failure");
    expect(junit).toContain("Get user");
    const html = renderHtml(summary);
    expect(html).toContain("X360 Rover");
    expect(html).toContain("Get user");
  });
});

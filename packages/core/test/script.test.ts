import { describe, expect, it } from "vitest";
import { createRequestFacade, runScript } from "../src/script/sandbox.js";
import type { RequestConfig } from "../src/types.js";

describe("script sandbox", () => {
  it("sets variables and records tests", async () => {
    const request: RequestConfig = { method: "GET", url: "https://example.test" };
    const runtime = {
      req: createRequestFacade(request),
      vars: {} as Record<string, string>,
      logs: [] as string[],
      tests: [] as Array<{ name: string; passed: boolean; error?: string }>,
    };
    await runScript(
      `
      x360.setVar("token", "abc");
      req.setHeader("X-Test", "1");
      test("sets header", function () { expect(req.getHeader("X-Test")).to.equal("1"); });
      console.log("hello");
      `,
      runtime,
    );
    expect(runtime.vars.token).toBe("abc");
    expect(request.headers?.[0].value).toBe("1");
    expect(runtime.tests[0].passed).toBe(true);
    expect(runtime.logs[0]).toBe("hello");
  });
});

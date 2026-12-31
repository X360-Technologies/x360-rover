import { describe, expect, it } from "vitest";
import { requestFromCurl } from "../src/import/curl.js";

describe("curl import", () => {
  it("parses method, headers, and JSON body", () => {
    const req = requestFromCurl(
      `curl -X POST https://example.test/posts -H "Content-Type: application/json" -d '{"title":"a"}'`,
      "Create",
    );
    expect(req.request.method).toBe("POST");
    expect(req.request.url).toBe("https://example.test/posts");
    expect(req.request.body?.type).toBe("json");
    expect(req.request.headers?.[0].name).toBe("Content-Type");
  });
});

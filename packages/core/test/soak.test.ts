import { describe, expect, it } from "vitest";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { startMockServer } from "./helpers/mock-server.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("soak", () => {
  it("runs 10000 local requests without unbounded memory growth", async () => {
    const server = await startMockServer();
    const before = process.memoryUsage().heapUsed;
    try {
      const prepared = await prepareRequest({ method: "GET", url: `${server.url}/echo` }, ctx, {}, ".");
      for (let i = 0; i < 200; i++) {
        await sendPrepared(prepared, { cookies: false });
      }
      const warmed = process.memoryUsage().heapUsed;
      for (let i = 0; i < 10000; i++) {
        const response = await sendPrepared(prepared, { cookies: false });
        if (response.status !== 200) throw new Error(`unexpected status ${response.status}`);
      }
      const after = process.memoryUsage().heapUsed;
      expect(after - warmed).toBeLessThan(250 * 1024 * 1024);
      expect(before).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  }, 120000);
});

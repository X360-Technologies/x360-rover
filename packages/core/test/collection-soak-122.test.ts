import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import v8 from "node:v8";
import { describe, expect, it } from "vitest";
import { saveCollection } from "../src/format/yaml.js";
import { runCollection } from "../src/runner/run.js";

describe("1.2.2 collection soak", () => {
  it("runs a 1000-request collection within the time budget and without heap growth", async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soak-122-"));
    saveCollection(dir, { kind: "collection", name: "soak", version: 1, baseUrl: `http://127.0.0.1:${port}` });
    for (let index = 0; index < 1000; index++) {
      const name = String(index + 1).padStart(4, "0");
      fs.writeFileSync(path.join(dir, `${name}.x360.yaml`), `kind: request\nname: r${name}\nrequest:\n  method: GET\n  url: /item/${name}\n`);
    }
    try {
      const warm = await runCollection({ collectionDir: dir, cwd: dir, history: false, requestFilter: "r0001" });
      expect(warm.results[0]?.status).toBe(200);
      const before = v8.getHeapStatistics().used_heap_size;
      const started = Date.now();
      const summary = await runCollection({ collectionDir: dir, cwd: dir, history: false, timeoutMs: 5000 });
      const elapsed = Date.now() - started;
      const after = v8.getHeapStatistics().used_heap_size;
      expect(summary.results).toHaveLength(1000);
      expect(summary.results.every((item) => item.status === 200)).toBe(true);
      expect(elapsed).toBeLessThan(60_000);
      expect(after - before).toBeLessThan(80 * 1024 * 1024);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  }, 90000);
});

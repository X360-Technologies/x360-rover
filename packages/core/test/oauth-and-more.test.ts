import http from "node:http";
import { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { expect as xexpect } from "../src/assert/expect.js";
import { loadIterationData } from "../src/data/iterations.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toCurl } from "../src/snippet/curl.js";

describe("oauth, assertions, and iteration json", () => {
  it("fetches an OAuth2 client-credentials token and calls the API", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/token") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ access_token: "tok-123", expires_in: 3600 }));
        return;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ auth: req.headers.authorization }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };
    const prepared = await prepareRequest(
      {
        method: "GET",
        url: `http://127.0.0.1:${port}/me`,
        auth: {
          type: "oauth2",
          oauth2: {
            grantType: "client_credentials",
            accessTokenUrl: `http://127.0.0.1:${port}/token`,
            clientId: "id",
            clientSecret: "secret",
          },
        },
      },
      ctx,
      {},
      ".",
    );
    const res = await sendPrepared(prepared);
    expect((res.bodyJson as { auth: string }).auth).toBe("Bearer tok-123");
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it("produces clear assertion diffs", () => {
    expect(() => xexpect(1).to.equal(2)).toThrow(/expected 1 to equal 2/);
    expect(() => xexpect({ a: 1 }).to.eql({ a: 2 })).toThrow(/deeply equal/);
    xexpect("abc").to.include("b");
    xexpect([1, 2]).to.include(2);
    xexpect({ status: 200 }).to.have.status(200);
  });

  it("loads JSON iteration data and emits curl auth snippets", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "iter-")), "rows.json");
    fs.writeFileSync(file, JSON.stringify([{ id: 1 }, { id: 2 }]));
    expect(loadIterationData(file)).toEqual([{ id: "1" }, { id: "2" }]);
    const curl = toCurl({
      kind: "request",
      name: "auth",
      request: { method: "GET", url: "https://example.test", auth: { type: "bearer", token: "abc" } },
    });
    expect(curl).toContain("Bearer abc");
  });
});

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { startMockServer } from "../../core/test/helpers/mock-server.js";

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");

function run(args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: { ...process.env, ...env, X360_FORCE_LOCAL: env.CI ? undefined : "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe("CLI e2e", () => {
  let server: Awaited<ReturnType<typeof startMockServer>>;
  let collection: string;
  let outDir: string;

  beforeAll(async () => {
    server = await startMockServer();
    collection = fs.mkdtempSync(path.join(os.tmpdir(), "x360-cli-"));
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-out-"));
    fs.writeFileSync(
      path.join(collection, "x360.collection.yaml"),
      `kind: collection\nname: CLI Mock\nversion: 1\nbaseUrl: ${server.url}\n`,
    );
    fs.mkdirSync(path.join(collection, "environments"));
    fs.writeFileSync(
      path.join(collection, "environments", "local.yaml"),
      "kind: environment\nname: local\nsecrets:\n  - API_TOKEN\n",
    );
    fs.writeFileSync(
      path.join(collection, "ok.x360.yaml"),
      `kind: request\nname: Echo\nseq: 1\ntags: [smoke]\nrequest:\n  method: GET\n  url: /echo\n  headers:\n    - name: Authorization\n      value: "Bearer {{secret:API_TOKEN}}"\ntests:\n  - name: status\n    expression: res.status === 200\n`,
    );
    fs.writeFileSync(
      path.join(collection, "fail.x360.yaml"),
      `kind: request\nname: Missing\nseq: 2\ntags: [slow]\nrequest:\n  method: GET\n  url: /nope\ntests:\n  - name: status\n    expression: res.status === 200\n`,
    );
  });

  afterAll(async () => {
    await server.close();
  });

  it("runs locally without a license and writes valid reports", async () => {
    const result = await run(
      ["run", collection, "--env", "local", "--request", "Echo", "--reporter", "console", "--reporter", "json", "--reporter", "junit", "--reporter", "html", "--out", outDir],
      { API_TOKEN: "super-secret-token", X360_FORCE_LOCAL: "1" },
    );
    expect(result.status).toBe(0);
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(combined).not.toContain("super-secret-token");
    const junit = fs.readFileSync(path.join(outDir, "x360-junit.xml"), "utf8");
    expect(junit).toContain("<testsuites");
    expect(junit).not.toContain("super-secret-token");
    const json = JSON.parse(fs.readFileSync(path.join(outDir, "x360-report.json"), "utf8"));
    expect(json.passed).toBe(1);
    const html = fs.readFileSync(path.join(outDir, "x360-report.html"), "utf8");
    expect(html).toContain("X360 Rover");
    expect(html).not.toContain("super-secret-token");
  });

  it("filters tags, bails, and returns non-zero on failure", async () => {
    const tagged = await run(["run", collection, "--tag", "smoke", "--reporter", "console"], { X360_FORCE_LOCAL: "1" });
    expect(tagged.status).toBe(0);
    const failed = await run(["run", collection, "--bail", "--reporter", "console"], { X360_FORCE_LOCAL: "1" });
    expect(failed.status).toBe(1);
  });

  it("runs iterations from CSV", async () => {
    const csv = path.join(collection, "rows.csv");
    fs.writeFileSync(csv, "n\n1\n2\n");
    const result = await run(["run", collection, "--request", "Echo", "--iteration-data", csv, "--reporter", "json", "--out", outDir], {
      X360_FORCE_LOCAL: "1",
    });
    expect(result.status).toBe(0);
    const json = JSON.parse(fs.readFileSync(path.join(outDir, "x360-report.json"), "utf8"));
    expect(json.total).toBe(2);
  });

  it("enforces the CI license gate", () => {
    const denied = spawnSync(process.execPath, [cli, "license"], {
      encoding: "utf8",
      env: { ...process.env, CI: "true", X360_FORCE_LOCAL: "", X360_LICENSE_KEY: "", X360_LICENSE_GRACE: "" },
    });
    expect(denied.status).toBe(2);

    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    // CLI uses the embedded production/dev public key, so a random key must fail.
    const payload = {
      iss: "X360 AI Tech",
      licensee: "Nope",
      plan: "ci",
      seats: 1,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const token = `x360lic.v1.${payloadB64}.${sign(null, Buffer.from(payloadB64), privateKey).toString("base64url")}`;
    const wrong = spawnSync(process.execPath, [cli, "license"], {
      encoding: "utf8",
      env: { ...process.env, CI: "true", X360_FORCE_LOCAL: "", X360_LICENSE_KEY: token },
    });
    expect(wrong.status).toBe(2);
    expect(publicKey).toBeTruthy();

    const validPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../tools/license/dev-ci.lic");
    const expiredPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../tools/license/dev-expired.lic");
    if (fs.existsSync(validPath)) {
      const valid = fs.readFileSync(validPath, "utf8").trim();
      const ok = spawnSync(process.execPath, [cli, "license"], {
        encoding: "utf8",
        env: { ...process.env, CI: "true", X360_FORCE_LOCAL: "", X360_LICENSE_KEY: valid },
      });
      expect(ok.status).toBe(0);
      const tampered = spawnSync(process.execPath, [cli, "license"], {
        encoding: "utf8",
        env: { ...process.env, CI: "true", X360_FORCE_LOCAL: "", X360_LICENSE_KEY: valid.slice(0, -2) + "aa" },
      });
      expect(tampered.status).toBe(2);
    }
    if (fs.existsSync(expiredPath)) {
      const expired = fs.readFileSync(expiredPath, "utf8").trim();
      const expiredRun = spawnSync(process.execPath, [cli, "license"], {
        encoding: "utf8",
        env: { ...process.env, CI: "true", X360_FORCE_LOCAL: "", X360_LICENSE_KEY: expired },
      });
      expect(expiredRun.status).toBe(2);
    }
  });

  it("runs a WebSocket request from the CLI", async () => {
    const { WebSocketServer } = await import("ws");
    const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    wss.on("connection", (socket) => {
      socket.on("message", (data) => socket.send(String(data)));
    });
    await new Promise<void>((resolve) => wss.on("listening", () => resolve()));
    const address = wss.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-ws-"));
    fs.writeFileSync(path.join(dir, "x360.collection.yaml"), "kind: collection\nname: Socket\nversion: 1\n");
    fs.writeFileSync(
      path.join(dir, "echo.x360.yaml"),
      `kind: request\nname: Echo\nrequest:\n  protocol: websocket\n  method: GET\n  url: ws://127.0.0.1:${port}\n  websocket:\n    messages: [hello]\n    waitMs: 2000\ntests:\n  - name: echoed\n    expression: res.body.messages.includes("hello")\n`,
    );
    try {
      const result = await run(["run", dir, "--reporter", "console"]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Echo");
    } finally {
      wss.close();
    }
  });
});

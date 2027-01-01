import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { describe, expect, it } from "vitest";
import { runCollection } from "../src/runner/run.js";
import { runProtocol } from "../src/protocol/session.js";
import { sendPrepared } from "../src/http/client.js";
import { renderConsole, renderJUnit } from "../src/reporters/index.js";
import { GRPC_STATUS_NAMES } from "../src/protocol/grpc-status.js";
import { execFileSync } from "node:child_process";
import { generateTlsBundle } from "./helpers/certs.js";
import { saveCollection, saveRequest } from "../src/format/yaml.js";

const PROTO = `syntax = "proto3";
package echo;
service Echo {
  rpc Say (Msg) returns (Msg);
  rpc Lots (Msg) returns (stream Msg);
  rpc Collect (stream Msg) returns (Msg);
  rpc Chat (stream Msg) returns (stream Msg);
}
message Msg { string text = 1; }
`;

type Mode = "plain" | "tls" | "mtls";

function fail(code: number, message: string): grpc.ServiceError {
  const error = new Error(message) as grpc.ServiceError;
  error.code = code;
  error.details = message;
  return error;
}

async function startServer(mode: Mode) {
  const tls = generateTlsBundle();
  const proto = path.join(tls.dir, "echo.proto");
  fs.writeFileSync(proto, PROTO);
  const definition = protoLoader.loadSync(proto, { keepCase: true });
  const loaded = grpc.loadPackageDefinition(definition) as unknown as {
    echo: { Echo: { service: grpc.ServiceDefinition } };
  };
  const server = new grpc.Server();
  const reply = (text: string, callback: grpc.sendUnaryData<{ text: string }>) => {
    const code = Number(text);
    if (Number.isInteger(code) && code > 0 && code <= 16) {
      callback(fail(code, GRPC_STATUS_NAMES[code]));
      return;
    }
    callback(null, { text: `echo:${text}` });
  };
  server.addService(loaded.echo.Echo.service, {
    Say: (call: grpc.ServerUnaryCall<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
      reply(call.request.text, callback);
    },
    Lots: (call: grpc.ServerWritableStream<{ text: string }, { text: string }>) => {
      const code = Number(call.request.text);
      if (Number.isInteger(code) && code > 0 && code <= 16) {
        call.emit("error", fail(code, GRPC_STATUS_NAMES[code]));
        return;
      }
      call.write({ text: `${call.request.text}-1` });
      call.end();
    },
    Collect: (call: grpc.ServerReadableStream<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
      const parts: string[] = [];
      call.on("data", (message: { text: string }) => parts.push(message.text));
      call.on("end", () => reply(parts[0] || "", callback));
    },
    Chat: (call: grpc.ServerDuplexStream<{ text: string }, { text: string }>) => {
      call.on("data", (message: { text: string }) => {
        const code = Number(message.text);
        if (Number.isInteger(code) && code > 0 && code <= 16) {
          call.emit("error", fail(code, GRPC_STATUS_NAMES[code]));
          return;
        }
        call.write({ text: `chat:${message.text}` });
      });
      call.on("end", () => call.end());
    },
  });
  const credentials =
    mode === "plain"
      ? grpc.ServerCredentials.createInsecure()
      : grpc.ServerCredentials.createSsl(
          mode === "mtls" ? fs.readFileSync(tls.caCert) : null,
          [{ cert_chain: fs.readFileSync(tls.serverCert), private_key: fs.readFileSync(tls.serverKey) }],
          mode === "mtls",
        );
  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync("127.0.0.1:0", credentials, (err, bound) => (err ? reject(err) : resolve(bound)));
  });
  const scheme = mode === "plain" ? "grpc" : "grpcs";
  const url = `${scheme}://127.0.0.1:${port}`;
  const clientTls =
    mode === "plain"
      ? undefined
      : {
          caFile: tls.caCert,
          ...(mode === "mtls" ? { certFile: tls.clientCert, keyFile: tls.clientKey } : {}),
        };
  return { tls, proto, server, url, clientTls };
}

describe("1.2.4 gRPC status and editor TLS", () => {
  for (const mode of ["plain", "tls", "mtls"] as Mode[]) {
    it(`returns every gRPC status for unary and streams over ${mode}`, async () => {
      const started = await startServer(mode);
      try {
        const ok = await runProtocol(
          { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
          started.url,
          {},
          started.tls.dir,
          undefined,
          5000,
          started.clientTls,
        );
        expect(ok.status).toBe(200);
        expect(ok.grpc).toMatchObject({ code: 0, status: "OK" });

        for (let code = 1; code <= 16; code++) {
          const name = GRPC_STATUS_NAMES[code];
          const unary = await runProtocol(
            { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: JSON.stringify({ text: String(code) }) } },
            started.url,
            {},
            started.tls.dir,
            undefined,
            5000,
            started.clientTls,
          );
          expect(unary.grpc?.code, name).toBe(code);
          expect(unary.grpc?.status, name).toBe(name);
          expect(unary.status, name).toBe(code);

          const serverStream = await runProtocol(
            { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Lots", streaming: "server", message: JSON.stringify({ text: String(code) }) } },
            started.url,
            {},
            started.tls.dir,
            undefined,
            5000,
            started.clientTls,
          );
          expect(serverStream.grpc?.status, `server ${name}`).toBe(name);

          const clientStream = await runProtocol(
            { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Collect", streaming: "client", messages: [JSON.stringify({ text: String(code) })] } },
            started.url,
            {},
            started.tls.dir,
            undefined,
            5000,
            started.clientTls,
          );
          expect(clientStream.grpc?.status, `client ${name}`).toBe(name);

          const bidi = await runProtocol(
            { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Chat", streaming: "bidi", message: JSON.stringify([{ text: String(code) }]) } },
            started.url,
            {},
            started.tls.dir,
            undefined,
            5000,
            started.clientTls,
          );
          expect(bidi.grpc?.status, `bidi ${name}`).toBe(name);
        }
      } finally {
        started.server.forceShutdown();
      }
    }, 60000);
  }

  it("asserts gRPC status names in YAML tests and pm/bru scripts", async () => {
    const started = await startServer("plain");
    const dir = started.tls.dir;
    try {
      saveCollection(dir, { kind: "collection", name: "grpc-status", version: 1 });
      saveRequest(path.join(dir, "missing.x360.yaml"), {
        kind: "request",
        name: "Missing",
        request: {
          method: "POST",
          url: started.url,
          protocol: "grpc",
          grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"5"}' },
        },
        tests: [
          { name: "name", expression: "grpc.status === 'NOT_FOUND'" },
          { name: "code", expression: "response.status === 5" },
          { name: "pm", script: "pm.test('status', () => pm.response.to.have.status('NOT_FOUND')); pm.test('code', () => pm.expect(pm.response.grpc.code).to.equal(5));" },
          { name: "bru", script: "test('bru status', () => expect(res.grpc.status).to.equal('NOT_FOUND'));" },
        ],
      });
      const summary = await runCollection({ collectionDir: dir, history: false, scriptsEnabled: true });
      expect(summary.results[0]?.passed, summary.results[0]?.error || summary.results[0]?.assertions.map((item) => item.error).join("; ")).toBe(true);
      expect(summary.results[0]?.response?.grpc?.status).toBe("NOT_FOUND");
      const consoleText = renderConsole(summary);
      expect(consoleText).toContain("gRPC NOT_FOUND (5)");
      const junit = renderJUnit(summary);
      expect(junit).toContain("gRPC NOT_FOUND (5)");
    } finally {
      started.server.forceShutdown();
    }
  }, 20000);

  it("keeps a successful gRPC call at HTTP status 200", async () => {
    const started = await startServer("plain");
    try {
      saveCollection(started.tls.dir, { kind: "collection", name: "grpc-ok", version: 1 });
      saveRequest(path.join(started.tls.dir, "ok.x360.yaml"), {
        kind: "request",
        name: "Ok",
        request: {
          method: "POST",
          url: started.url,
          protocol: "grpc",
          grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' },
        },
        tests: [{ name: "legacy", expression: "res.status === 200" }],
      });
      const summary = await runCollection({ collectionDir: started.tls.dir, history: false });
      expect(summary.results[0]?.passed).toBe(true);
      expect(summary.results[0]?.status).toBe(200);
      expect(summary.results[0]?.response?.grpc?.status).toBe("OK");
    } finally {
      started.server.forceShutdown();
    }
  });

  it("explains an untrusted CA, a key mismatch, and a successful HTTP mTLS call", async () => {
    const tls = generateTlsBundle();
    const other = generateTlsBundle();
    const server = https.createServer(
      {
        key: fs.readFileSync(tls.serverKey),
        cert: fs.readFileSync(tls.serverCert),
        ca: fs.readFileSync(tls.caCert),
        requestCert: true,
        rejectUnauthorized: true,
      },
      (_req, res) => {
        res.end("mtls-ok");
      },
    );
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
    });
    try {
      const ok = await sendPrepared(
        { method: "GET", url: `https://127.0.0.1:${port}/`, headers: {}, timeoutMs: 5000 },
        { tls: { caFile: tls.caCert, certFile: tls.clientCert, keyFile: tls.clientKey } },
      );
      expect(ok.bodyText).toBe("mtls-ok");

      await expect(
        sendPrepared(
          { method: "GET", url: `https://127.0.0.1:${port}/`, headers: {}, timeoutMs: 5000 },
          { tls: { certFile: tls.clientCert, keyFile: tls.clientKey } },
        ),
      ).rejects.toThrow(/not trusted|CA/i);

      await expect(
        sendPrepared(
          { method: "GET", url: `https://127.0.0.1:${port}/`, headers: {}, timeoutMs: 5000 },
          { tls: { caFile: tls.caCert, certFile: tls.clientCert, keyFile: other.clientKey } },
        ),
      ).rejects.toThrow(/do not match|mismatch|TLS/i);
    } finally {
      server.close();
      server.closeAllConnections?.();
      server.closeIdleConnections?.();
    }
  }, 20000);

  it("loads a PFX client certificate in process and never puts the passphrase on a command line", async () => {
    const source = fs.readFileSync(new URL("../src/protocol/grpc.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/openssl|execFileSync|spawn\(/);
    const started = await startServer("mtls");
    const passphrase = "pfx-secret-value";
    const pfx = path.join(started.tls.dir, "client.pfx");
    execFileSync("openssl", [
      "pkcs12",
      "-export",
      "-out",
      pfx,
      "-inkey",
      started.tls.clientKey,
      "-in",
      started.tls.clientCert,
      "-passout",
      `pass:${passphrase}`,
    ]);
    try {
      const ok = await runProtocol(
        { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
        started.url,
        {},
        started.tls.dir,
        undefined,
        5000,
        { caFile: started.tls.caCert, pfxFile: pfx, passphrase },
      );
      expect(ok.grpc?.status).toBe("OK");
      await expect(
        runProtocol(
          { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
          started.url,
          {},
          started.tls.dir,
          undefined,
          5000,
          { caFile: started.tls.caCert, pfxFile: pfx, passphrase: "wrong-passphrase" },
        ),
      ).rejects.toThrow(/passphrase/i);
    } finally {
      started.server.forceShutdown();
    }
  });

  it("rejects an mTLS gRPC call that omits the client certificate", async () => {
    const started = await startServer("mtls");
    try {
      await expect(
        runProtocol(
          { method: "POST", url: started.url, protocol: "grpc", grpc: { protoPath: started.proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
          started.url,
          {},
          started.tls.dir,
          undefined,
          5000,
          { caFile: started.tls.caCert },
        ),
      ).rejects.toThrow(/TLS|certificate|handshake|not trusted/i);
    } finally {
      started.server.forceShutdown();
    }
  });
});

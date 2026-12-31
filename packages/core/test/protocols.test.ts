import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { describe, expect, it } from "vitest";
import { prepareRequest, sendPrepared } from "../src/http/execute.js";
import { runProtocol } from "../src/protocol/session.js";
import { createPkce } from "../src/http/pkce.js";
import { applyAuth, clearOAuthCache } from "../src/http/auth.js";
import { startMockServer } from "./helpers/mock-server.js";
import { generateTlsBundle } from "./helpers/certs.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("protocols, timings, and oauth grants", () => {
  it("records DNS, connect, TLS, TTFB, and download timings", async () => {
    const tls = generateTlsBundle();
    const server = await startMockServer({
      tls: { key: fs.readFileSync(tls.serverKey), cert: fs.readFileSync(tls.serverCert) },
    });
    try {
      const prepared = await prepareRequest({ method: "GET", url: `${server.url}/echo` }, ctx, {}, ".");
      const response = await sendPrepared(prepared, {
        cookies: false,
        tls: { caFile: tls.caCert },
      });
      expect(response.status).toBe(200);
      expect(response.timeline?.timings.dnsMs).toBeGreaterThanOrEqual(0);
      expect(response.timeline?.timings.connectMs).toBeGreaterThanOrEqual(0);
      expect(response.timeline?.timings.tlsMs).toBeGreaterThanOrEqual(0);
      expect(response.timeline?.timings.ttfbMs).toBeGreaterThanOrEqual(0);
      expect(response.timeline?.timings.downloadMs).toBeGreaterThanOrEqual(0);
    } finally {
      await server.close();
    }
  });

  it("echoes a WebSocket message and reads SSE events", async () => {
    const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    wss.on("connection", (socket) => {
      socket.on("message", (data) => socket.send(String(data)));
    });
    await new Promise<void>((resolve) => wss.on("listening", resolve));
    const wsPort = (wss.address() as AddressInfo).port;
    const ws = await runProtocol(
      { method: "GET", url: `ws://127.0.0.1:${wsPort}`, protocol: "websocket", websocket: { messages: ["hello"], waitMs: 2000 } },
      `ws://127.0.0.1:${wsPort}`,
      {},
      ".",
    );
    expect(ws.bodyJson).toMatchObject({ messages: ["hello"] });
    wss.close();

    const sseServer = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: tick\ndata: one\n\n");
      res.write("data: two\n\n");
      res.end();
    });
    await new Promise<void>((resolve) => sseServer.listen(0, "127.0.0.1", resolve));
    const ssePort = (sseServer.address() as AddressInfo).port;
    const sse = await runProtocol(
      { method: "GET", url: `http://127.0.0.1:${ssePort}`, protocol: "sse", sse: { maxEvents: 2, waitMs: 2000 } },
      `http://127.0.0.1:${ssePort}`,
      {},
      ".",
    );
    expect((sse.bodyJson as { events: unknown[] }).events.length).toBe(2);
    await new Promise<void>((resolve, reject) => sseServer.close((err) => (err ? reject(err) : resolve())));
  });

  it("calls a local gRPC unary method and a server stream", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grpc-"));
    const proto = path.join(dir, "echo.proto");
    fs.writeFileSync(
      proto,
      `syntax = "proto3";
package echo;
service Echo {
  rpc Say (Msg) returns (Msg);
  rpc Lots (Msg) returns (stream Msg);
  rpc Collect (stream Msg) returns (Msg);
  rpc Chat (stream Msg) returns (stream Msg);
}
message Msg { string text = 1; }
`,
    );
    const definition = protoLoader.loadSync(proto, { keepCase: true });
    const loaded = grpc.loadPackageDefinition(definition) as unknown as {
      echo: { Echo: grpc.ServiceClientConstructor };
    };
    const server = new grpc.Server();
    server.addService(loaded.echo.Echo.service, {
      Say: (call: grpc.ServerUnaryCall<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
        callback(null, { text: call.request.text });
      },
      Lots: (call: grpc.ServerWritableStream<{ text: string }, { text: string }>) => {
        call.write({ text: `${call.request.text}-1` });
        call.write({ text: `${call.request.text}-2` });
        call.end();
      },
      Collect: (call: grpc.ServerReadableStream<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
        const parts: string[] = [];
        call.on("data", (message) => parts.push(message.text));
        call.on("end", () => callback(null, { text: parts.join(",") }));
      },
      Chat: (call: grpc.ServerDuplexStream<{ text: string }, { text: string }>) => {
        call.on("data", (message) => call.write({ text: `chat:${message.text}` }));
        call.on("end", () => call.end());
      },
    });
    const port = await new Promise<number>((resolve, reject) => {
      server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (err, bound) => {
        if (err) reject(err);
        else resolve(bound);
      });
    });
    try {
      const unary = await runProtocol(
        {
          method: "POST",
          url: `127.0.0.1:${port}`,
          protocol: "grpc",
          grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' },
        },
        `127.0.0.1:${port}`,
        {},
        dir,
      );
      expect(unary.bodyJson).toMatchObject({ text: "hi" });
      const stream = await runProtocol(
        {
          method: "POST",
          url: `127.0.0.1:${port}`,
          protocol: "grpc",
          grpc: { protoPath: proto, service: "echo.Echo", method: "Lots", message: '{"text":"hi"}', streaming: "server" },
        },
        `127.0.0.1:${port}`,
        {},
        dir,
      );
      expect((stream.bodyJson as { messages: unknown[] }).messages).toHaveLength(2);
      const clientStream = await runProtocol(
        {
          method: "POST",
          url: `127.0.0.1:${port}`,
          protocol: "grpc",
          grpc: {
            protoPath: proto,
            service: "echo.Echo",
            method: "Collect",
            streaming: "client",
            messages: ['{"text":"a"}', '{"text":"b"}'],
          },
        },
        `127.0.0.1:${port}`,
        {},
        dir,
      );
      expect(clientStream.bodyJson).toMatchObject({ text: "a,b" });
      const bidi = await runProtocol(
        {
          method: "POST",
          url: `127.0.0.1:${port}`,
          protocol: "grpc",
          grpc: {
            protoPath: proto,
            service: "echo.Echo",
            method: "Chat",
            streaming: "bidi",
            message: '[{"text":"one"},{"text":"two"}]',
          },
        },
        `127.0.0.1:${port}`,
        {},
        dir,
      );
      expect((bidi.bodyJson as { messages: Array<{ text: string }> }).messages.map((item) => item.text)).toEqual([
        "chat:one",
        "chat:two",
      ]);
      const { inspectGrpc } = await import("../src/protocol/grpc.js");
      const catalog = await inspectGrpc({ protoPath: proto, collectionDir: dir });
      const echo = catalog.find((service) => service.name === "echo.Echo");
      expect(echo?.methods.map((method) => method.streaming).sort()).toEqual(["bidi", "client", "server", "unary"]);
      expect(echo?.methods.find((method) => method.name === "Say")?.template).toContain("text");
      const { ReflectionService } = await import("@grpc/reflection");
      const reflected = new grpc.Server();
      reflected.addService(loaded.echo.Echo.service, {
        Say: (call: grpc.ServerUnaryCall<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
          callback(null, { text: `echo:${call.request.text}` });
        },
        Lots: (call: grpc.ServerWritableStream<{ text: string }, { text: string }>) => call.end(),
        Collect: (call: grpc.ServerReadableStream<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
          call.on("data", () => undefined);
          call.on("end", () => callback(null, { text: "" }));
        },
        Chat: (call: grpc.ServerDuplexStream<{ text: string }, { text: string }>) => call.end(),
      });
      new ReflectionService(definition).addToServer(reflected);
      const reflectedPort = await new Promise<number>((resolve, reject) => {
        reflected.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (err, bound) => {
          if (err) reject(err);
          else resolve(bound);
        });
      });
      try {
        const viaReflection = await runProtocol(
          {
            method: "POST",
            url: `127.0.0.1:${reflectedPort}`,
            protocol: "grpc",
            grpc: { useReflection: true, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' },
          },
          `127.0.0.1:${reflectedPort}`,
          {},
          dir,
        );
        expect(viaReflection.bodyJson).toMatchObject({ text: "echo:hi" });
      } finally {
        reflected.forceShutdown();
      }
    } finally {
      server.forceShutdown();
    }
  });

  it("supports password, authorization code with PKCE, and refresh", async () => {
    clearOAuthCache();
    const pkce = createPkce();
    const server = await startMockServer({
      handler: (req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(chunk as Buffer));
        req.on("end", () => {
          const body = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          const grant = body.get("grant_type");
          res.setHeader("content-type", "application/json");
          if (grant === "password" && body.get("username") === "ada") {
            res.end(JSON.stringify({ access_token: "pw-token", refresh_token: "refresh-1", expires_in: 1 }));
            return;
          }
          if (grant === "authorization_code" && body.get("code_verifier") === pkce.verifier) {
            res.end(JSON.stringify({ access_token: "code-token", expires_in: 3600 }));
            return;
          }
          if (grant === "refresh_token" && body.get("refresh_token") === "refresh-1") {
            res.end(JSON.stringify({ access_token: "refreshed", expires_in: 3600 }));
            return;
          }
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "invalid_grant" }));
        });
      },
    });
    try {
      const headers: Record<string, string> = {};
      await applyAuth(
        {
          type: "oauth2",
          oauth2: {
            grantType: "password",
            accessTokenUrl: `${server.url}/token`,
            clientId: "client",
            clientSecret: "secret",
            username: "ada",
            password: "pw",
          },
        },
        headers,
        new URL(server.url),
        ctx,
      );
      expect(headers.Authorization).toBe("Bearer pw-token");
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const refreshed: Record<string, string> = {};
      await applyAuth(
        {
          type: "oauth2",
          oauth2: {
            grantType: "password",
            accessTokenUrl: `${server.url}/token`,
            clientId: "client",
            clientSecret: "secret",
            username: "ada",
            password: "pw",
          },
        },
        refreshed,
        new URL(server.url),
        ctx,
      );
      expect(refreshed.Authorization).toBe("Bearer refreshed");

      const codeHeaders: Record<string, string> = {};
      await applyAuth(
        {
          type: "oauth2",
          oauth2: {
            grantType: "authorization_code",
            accessTokenUrl: `${server.url}/token`,
            clientId: "client",
            clientSecret: "secret",
            code: "abc",
            redirectUri: "http://127.0.0.1/callback",
            codeVerifier: pkce.verifier,
          },
        },
        codeHeaders,
        new URL(server.url),
        ctx,
      );
      expect(codeHeaders.Authorization).toBe("Bearer code-token");
      expect(pkce.challenge.length).toBeGreaterThan(20);
    } finally {
      await server.close();
      clearOAuthCache();
    }
  });
});

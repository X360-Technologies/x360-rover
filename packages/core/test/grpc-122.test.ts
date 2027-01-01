import fs from "node:fs";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { ReflectionService } from "@grpc/reflection";
import { describe, expect, it } from "vitest";
import { inspectGrpc } from "../src/protocol/grpc.js";
import { runProtocol } from "../src/protocol/session.js";
import { generateTlsBundle } from "./helpers/certs.js";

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

describe("1.2.2 gRPC transports", () => {
  for (const mode of ["plain", "tls", "mtls"] as Mode[]) {
    it(`runs unary, streams, reflection, metadata, deadlines, and errors over ${mode}`, async () => {
      const tls = generateTlsBundle();
      const proto = path.join(tls.dir, "echo.proto");
      fs.writeFileSync(proto, PROTO);
      const definition = protoLoader.loadSync(proto, { keepCase: true });
      const loaded = grpc.loadPackageDefinition(definition) as unknown as {
        echo: { Echo: { service: grpc.ServiceDefinition } };
      };
      const server = new grpc.Server();
      const guard = (call: { metadata: grpc.Metadata }) => {
        if (call.metadata.get("authorization")[0] !== "Bearer grpc-token") {
          const error = new Error("missing metadata") as grpc.ServiceError;
          error.code = grpc.status.UNAUTHENTICATED;
          throw error;
        }
      };
      server.addService(loaded.echo.Echo.service, {
        Say: (call: grpc.ServerUnaryCall<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
          try {
            guard(call);
          } catch (err) {
            callback(err as grpc.ServiceError);
            return;
          }
          if (call.request.text === "slow") {
            setTimeout(() => callback(null, { text: "late" }), 1500);
            return;
          }
          if (call.request.text === "boom") {
            callback({ code: grpc.status.INTERNAL, message: "boom" });
            return;
          }
          callback(null, { text: `echo:${call.request.text}` });
        },
        Lots: (call: grpc.ServerWritableStream<{ text: string }, { text: string }>) => {
          try {
            guard(call);
          } catch (err) {
            call.destroy(err as Error);
            return;
          }
          call.write({ text: `${call.request.text}-1` });
          call.write({ text: `${call.request.text}-2` });
          call.end();
        },
        Collect: (call: grpc.ServerReadableStream<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
          const parts: string[] = [];
          call.on("data", (message: { text: string }) => parts.push(message.text));
          call.on("end", () => {
            try {
              guard(call);
              callback(null, { text: parts.join(",") });
            } catch (err) {
              callback(err as grpc.ServiceError);
            }
          });
        },
        Chat: (call: grpc.ServerDuplexStream<{ text: string }, { text: string }>) => {
          call.on("data", (message: { text: string }) => call.write({ text: `chat:${message.text}` }));
          call.on("end", () => call.end());
        },
      });
      new ReflectionService(definition).addToServer(server);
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
      const headers = { authorization: "Bearer grpc-token" };
      try {
        const unary = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect(unary.bodyJson).toMatchObject({ text: "echo:hi" });
        expect(unary.status).toBe(200);
        expect(unary.grpc).toMatchObject({ code: 0, status: "OK" });

        const reflected = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { useReflection: true, service: "echo.Echo", method: "Say", message: '{"text":"ref"}' } },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect(reflected.bodyJson).toMatchObject({ text: "echo:ref" });

        const serverStream = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Lots", streaming: "server", message: '{"text":"n"}' } },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect((serverStream.bodyJson as { messages: Array<{ text: string }> }).messages.map((item) => item.text)).toEqual(["n-1", "n-2"]);

        const clientStream = await runProtocol(
          {
            method: "POST",
            url,
            protocol: "grpc",
            grpc: { protoPath: proto, service: "echo.Echo", method: "Collect", streaming: "client", messages: ['{"text":"a"}', '{"text":"b"}'] },
          },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect(clientStream.bodyJson).toMatchObject({ text: "a,b" });

        const bidi = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Chat", streaming: "bidi", message: '[{"text":"one"},{"text":"two"}]' } },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect((bidi.bodyJson as { messages: Array<{ text: string }> }).messages.map((item) => item.text)).toEqual(["chat:one", "chat:two"]);

        const unauthenticated = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: '{"text":"hi"}' } },
          url,
          {},
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect(unauthenticated.status).toBe(16);
        expect(unauthenticated.grpc).toMatchObject({ code: 16, status: "UNAUTHENTICATED" });

        const deadline = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: '{"text":"slow"}' } },
          url,
          headers,
          tls.dir,
          undefined,
          200,
          clientTls,
        );
        expect(deadline.grpc).toMatchObject({ code: 4, status: "DEADLINE_EXCEEDED" });

        const boom = await runProtocol(
          { method: "POST", url, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: '{"text":"boom"}' } },
          url,
          headers,
          tls.dir,
          undefined,
          5000,
          clientTls,
        );
        expect(boom.grpc?.status).toBe("INTERNAL");
        expect(boom.grpc?.message).toMatch(/boom/);

        if (mode === "plain") {
          const catalog = await inspectGrpc({ target: url, useReflection: true, collectionDir: tls.dir });
          expect(catalog.some((service) => service.name === "echo.Echo")).toBe(true);
        }
      } finally {
        server.forceShutdown();
      }
    }, 30000);
  }
});

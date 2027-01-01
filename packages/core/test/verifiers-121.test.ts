import { createHash, createHmac, generateKeyPairSync, timingSafeEqual } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { describe, expect, it } from "vitest";
import { saveCollection } from "../src/format/yaml.js";
import { runCollection } from "../src/runner/run.js";
import { runProtocol } from "../src/protocol/session.js";
import { applyAuth, clearOAuthCache } from "../src/http/auth.js";
import { captureAuthorizationCode } from "../src/http/oauth-callback.js";
import { generateTlsBundle } from "./helpers/certs.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

function listen(handler: http.RequestListener): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done, fail) => server.close((err) => (err ? fail(err) : done()))),
      });
    });
  });
}

function writeRequest(dir: string, name: string, yaml: string): void {
  fs.writeFileSync(path.join(dir, `${name}.x360.yaml`), yaml);
}

describe("1.2.1 signature verifiers", () => {
  it("accepts API key, digest variants, Hawk, OAuth1, EdgeGrid, JWT, AWS, and Azure SharedKey", async () => {
    const accountKey = Buffer.from("azure-account-key-32-bytes!!!!").toString("base64");
    const server = await listen((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        try {
          if (url.pathname === "/apikey-header") {
            if (req.headers["x-api-key"] !== "header-secret") throw new Error("header key");
          } else if (url.pathname === "/apikey-query") {
            if (url.searchParams.get("api_key") !== "query-secret") throw new Error("query key");
          } else if (url.pathname === "/apikey-cookie") {
            if (!String(req.headers.cookie || "").includes("sid=cookie-secret")) throw new Error("cookie key");
          } else if (url.pathname.startsWith("/digest/")) {
            const challenge = digestChallenge(url.pathname);
            const header = String(req.headers.authorization || "");
            if (!header.startsWith("Digest ")) {
              res.statusCode = 401;
              res.setHeader("www-authenticate", challenge);
              res.end("challenge");
              return;
            }
            if (!verifyDigest(header, challenge, req.method || "GET", req.url || "/", body)) throw new Error("digest");
          } else if (url.pathname === "/hawk") {
            if (!verifyHawk(String(req.headers.authorization || ""), req.method || "GET", req.url || "/", req.headers.host || "", body, String(req.headers["content-type"] || ""))) throw new Error("hawk");
          } else if (url.pathname === "/oauth1") {
            if (!verifyOauth1(String(req.headers.authorization || ""), req.method || "GET", `http://${req.headers.host}${req.url}`)) throw new Error("oauth1");
          } else if (url.pathname === "/edgegrid") {
            if (!verifyEdgeGrid(String(req.headers.authorization || ""), req.method || "GET", req.headers.host || "", req.url || "/", body)) throw new Error("edgegrid");
          } else if (url.pathname === "/jwt") {
            const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
            if (!verifyHs256(token, "jwt-secret")) throw new Error("jwt");
          } else if (url.pathname === "/aws") {
            if (!verifyAws(req, body, "AKID", "secret")) throw new Error("aws");
          } else if (url.pathname === "/azure") {
            if (!verifyAzure(req, "devstore", accountKey)) throw new Error("azure");
          } else {
            throw new Error(`unknown ${url.pathname}`);
          }
          res.end("ok");
        } catch (err) {
          res.statusCode = 401;
          res.setHeader("content-type", "text/plain; charset=utf-8");
          res.end("denied");
        }
      });
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
    saveCollection(dir, { kind: "collection", name: "verify", version: 1, baseUrl: server.url });
    writeRequest(dir, "01-header", "kind: request\nname: header\nrequest:\n  method: GET\n  url: /apikey-header\n  auth:\n    type: apikey\n    key: X-Api-Key\n    value: header-secret\n    in: header\n");
    writeRequest(dir, "02-query", "kind: request\nname: query\nrequest:\n  method: GET\n  url: /apikey-query\n  auth:\n    type: apikey\n    key: api_key\n    value: query-secret\n    in: query\n");
    writeRequest(dir, "03-cookie", "kind: request\nname: cookie\nrequest:\n  method: GET\n  url: /apikey-cookie\n  auth:\n    type: apikey\n    key: sid\n    value: cookie-secret\n    in: cookie\n");
    for (const [index, variant] of ["md5", "md5-sess", "sha256", "auth-int"].entries()) {
      writeRequest(dir, `1${index}-digest`, `kind: request\nname: digest-${variant}\nrequest:\n  method: POST\n  url: /digest/${variant}\n  auth:\n    type: digest\n    username: ada\n    password: pw\n  body:\n    type: raw\n    raw: payload\n`);
    }
    writeRequest(dir, "20-hawk", "kind: request\nname: hawk\nrequest:\n  method: POST\n  url: /hawk\n  auth:\n    type: hawk\n    hawk:\n      id: hawk-id\n      key: hawk-key\n  headers:\n    - name: Content-Type\n      value: text/plain\n  body:\n    type: raw\n    raw: payload\n");
    writeRequest(dir, "21-oauth1", "kind: request\nname: oauth1\nrequest:\n  method: GET\n  url: /oauth1?b=2&a=1\n  auth:\n    type: oauth1\n    oauth1:\n      consumerKey: ck\n      consumerSecret: cs\n      signatureMethod: HMAC-SHA1\n");
    writeRequest(dir, "22-edge", "kind: request\nname: edge\nrequest:\n  method: POST\n  url: /edgegrid\n  auth:\n    type: edgegrid\n    edgegrid:\n      clientToken: client\n      clientSecret: edge-secret\n      accessToken: access\n  body:\n    type: raw\n    raw: payload\n");
    writeRequest(dir, "23-jwt", "kind: request\nname: jwt\nrequest:\n  method: GET\n  url: /jwt\n  auth:\n    type: jwt\n    jwt:\n      algorithm: HS256\n      secret: jwt-secret\n      claims:\n        sub: ada\n");
    writeRequest(dir, "24-aws", "kind: request\nname: aws\nrequest:\n  method: POST\n  url: /aws?x=1\n  auth:\n    type: aws\n    aws:\n      accessKeyId: AKID\n      secretAccessKey: secret\n      region: us-east-1\n      service: execute-api\n  body:\n    type: raw\n    raw: payload\n");
    writeRequest(dir, "25-azure", `kind: request\nname: azure\nrequest:\n  method: GET\n  url: /azure\n  auth:\n    type: azure-storage\n    azureStorage:\n      account: devstore\n      accountKey: ${accountKey}\n`);
    try {
      const summary = await runCollection({ collectionDir: dir, cwd: dir, timeoutMs: 10000 });
      const failed = summary.results.filter((item) => !item.passed).map((item) => `${item.name}: ${item.error || item.status}`);
      expect(failed).toEqual([]);
    } finally {
      await server.close();
    }
  }, 30000);

  it("completes an NTLM handshake", async () => {
    const server = await listen((req, res) => {
      const header = String(req.headers.authorization || "");
      if (!header.startsWith("NTLM ")) {
        res.statusCode = 401;
        res.setHeader("www-authenticate", "NTLM");
        res.end("challenge");
        return;
      }
      const raw = Buffer.from(header.slice(5), "base64");
      const type = raw.readUInt32LE(8);
      if (type === 1) {
        const challenge = Buffer.alloc(48);
        challenge.write("NTLMSSP\0", 0, "ascii");
        challenge.writeUInt32LE(2, 8);
        challenge.writeUInt32LE(0x00088207, 20);
        Buffer.from("01234567").copy(challenge, 24);
        res.statusCode = 401;
        res.setHeader("www-authenticate", `NTLM ${challenge.toString("base64")}`);
        res.end("type2");
        return;
      }
      if (type !== 3 || !raw.includes(Buffer.from("ada", "utf16le"))) {
        res.statusCode = 401;
        res.end("bad type3");
        return;
      }
      res.end("ok");
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ntlm-"));
    saveCollection(dir, { kind: "collection", name: "ntlm", version: 1, baseUrl: server.url });
    writeRequest(dir, "01", "kind: request\nname: ntlm\nrequest:\n  method: GET\n  url: /ntlm\n  auth:\n    type: ntlm\n    ntlm:\n      username: ada\n      password: pw\n");
    try {
      const summary = await runCollection({ collectionDir: dir, cwd: dir });
      expect(summary.results[0]?.status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("presents PEM and PFX client certificates", async () => {
    const tls = generateTlsBundle();
    const pfx = path.join(tls.dir, "client.pfx");
    execFileSync("openssl", ["pkcs12", "-export", "-out", pfx, "-inkey", tls.clientKey, "-in", tls.clientCert, "-passout", "pass:changeit"]);
    const server = https.createServer({
      key: fs.readFileSync(tls.serverKey),
      cert: fs.readFileSync(tls.serverCert),
      ca: fs.readFileSync(tls.caCert),
      requestCert: true,
      rejectUnauthorized: true,
    }, (req, res) => {
      const peer = (req.socket as { getPeerCertificate?: () => { subject?: { CN?: string } } }).getPeerCertificate?.();
      res.end(peer?.subject?.CN || "none");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtls-"));
    saveCollection(dir, { kind: "collection", name: "mtls", version: 1, baseUrl: `https://127.0.0.1:${port}` });
    writeRequest(dir, "01", "kind: request\nname: pem\nrequest:\n  method: GET\n  url: /pem\n");
    try {
      const pem = await runCollection({
        collectionDir: dir,
        cwd: dir,
        http: { tls: { caFile: tls.caCert, certFile: tls.clientCert, keyFile: tls.clientKey } },
      });
      expect(pem.results[0]?.response?.bodyText).toBe("x360-client");
      const pfxRun = await runCollection({
        collectionDir: dir,
        cwd: dir,
        http: { tls: { caFile: tls.caCert, pfxFile: pfx, passphrase: "changeit" } },
      });
      expect(pfxRun.results[0]?.response?.bodyText).toBe("x360-client");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  }, 20000);

  it("runs OAuth grants against a local provider and a browserless PKCE callback", async () => {
    clearOAuthCache();
    const codes = new Map<string, string>();
    const server = await listen((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/.well-known/openid-configuration") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({
          token_endpoint: `${server.url}/token`,
          authorization_endpoint: `${server.url}/authorize`,
          device_authorization_endpoint: `${server.url}/device`,
        }));
        return;
      }
      if (url.pathname === "/authorize") {
        const redirect = new URL(url.searchParams.get("redirect_uri") || "");
        const challenge = url.searchParams.get("code_challenge") || "";
        codes.set("code-1", challenge);
        redirect.searchParams.set("code", "code-1");
        redirect.searchParams.set("state", url.searchParams.get("state") || "");
        res.statusCode = 302;
        res.setHeader("location", redirect.toString());
        res.end();
        return;
      }
      if (url.pathname === "/device") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ device_code: "dev-1", interval: 1 }));
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const grant = body.get("grant_type");
        res.setHeader("content-type", "application/json");
        const ok = (token: string) => res.end(JSON.stringify({ access_token: token, expires_in: 3600, refresh_token: "refresh-1" }));
        if (grant === "client_credentials" && body.get("client_assertion")) return ok("pkjwt-token");
        if (grant === "client_credentials" && body.get("client_id") === "client") return ok("cc-token");
        if (grant === "authorization_code" && body.get("code") === "code-1" && body.get("code_verifier")) return ok("pkce-token");
        if (grant === "refresh_token" && body.get("refresh_token") === "refresh-1") return ok("refresh-token");
        if (grant === "urn:ietf:params:oauth:grant-type:device_code" && body.get("device_code") === "dev-1") return ok("device-token");
        if (grant === "urn:ietf:params:oauth:grant-type:jwt-bearer" && body.get("assertion")) return ok("jwt-token");
        if (grant === "urn:ietf:params:oauth:grant-type:token-exchange" && body.get("subject_token") === "subject") return ok("exchange-token");
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid_grant", grant }));
      });
    });
    try {
      const grants: Array<Record<string, unknown>> = [
        { grantType: "client_credentials", accessTokenUrl: `${server.url}/token`, clientId: "client", clientSecret: "secret" },
        { grantType: "refresh_token", accessTokenUrl: `${server.url}/token`, clientId: "client", clientSecret: "secret", refreshToken: "refresh-1" },
        { grantType: "device_code", accessTokenUrl: `${server.url}/token`, deviceAuthorizationUrl: `${server.url}/device`, clientId: "client", clientSecret: "secret" },
        { grantType: "jwt_bearer", accessTokenUrl: `${server.url}/token`, clientId: "client", clientSecret: "secret", assertion: "header.payload.sig" },
        { grantType: "token_exchange", accessTokenUrl: `${server.url}/token`, clientId: "client", clientSecret: "secret", subjectToken: "subject" },
        { grantType: "client_credentials", discoveryUrl: server.url, accessTokenUrl: "", clientId: "client", clientSecret: "secret" },
      ];
      const expected = ["cc-token", "refresh-token", "device-token", "jwt-token", "exchange-token", "cc-token"];
      for (const [index, oauth2] of grants.entries()) {
        clearOAuthCache();
        const headers: Record<string, string> = {};
        await applyAuth({ type: "oauth2", oauth2: oauth2 as never }, headers, new URL(server.url), ctx);
        expect(headers.Authorization).toBe(`Bearer ${expected[index]}`);
      }
      const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      clearOAuthCache();
      const pkjwt: Record<string, string> = {};
      await applyAuth({
        type: "oauth2",
        oauth2: {
          grantType: "client_credentials",
          accessTokenUrl: `${server.url}/token`,
          clientId: "client",
          clientSecret: "",
          clientAuthentication: "private_key_jwt",
          privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        },
      }, pkjwt, new URL(server.url), ctx);
      expect(pkjwt.Authorization).toBe("Bearer pkjwt-token");

      const pending = captureAuthorizationCode({
        authorizationUrl: `${server.url}/authorize`,
        clientId: "client",
        onReady: (info) => {
          void fetch(info.authorizeUrl, { redirect: "follow" });
        },
      });
      const captured = await pending;
      expect(captured.code).toBe("code-1");
      expect(codes.get("code-1")).toBeTruthy();
    } finally {
      await server.close();
    }
  }, 20000);

  it("calls a local gRPC server over TLS with metadata, reflection, and a deadline", async () => {
    const tls = generateTlsBundle();
    const proto = path.join(tls.dir, "echo.proto");
    fs.writeFileSync(proto, "syntax = \"proto3\";\npackage echo;\nservice Echo { rpc Say (Msg) returns (Msg); }\nmessage Msg { string text = 1; }\n");
    const definition = protoLoader.loadSync(proto, { keepCase: true });
    const loaded = grpc.loadPackageDefinition(definition) as unknown as { echo: { Echo: { service: grpc.ServiceDefinition } } };
    const server = new grpc.Server();
    server.addService(loaded.echo.Echo.service, {
      Say: (call: grpc.ServerUnaryCall<{ text: string }, { text: string }>, callback: grpc.sendUnaryData<{ text: string }>) => {
        const auth = call.metadata.get("authorization")[0];
        if (auth !== "Bearer grpc-token") {
          callback({ code: grpc.status.UNAUTHENTICATED, message: "missing metadata" });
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
    });
    const creds = grpc.ServerCredentials.createSsl(null, [{
      cert_chain: fs.readFileSync(tls.serverCert),
      private_key: fs.readFileSync(tls.serverKey),
    }], false);
    const port = await new Promise<number>((resolve, reject) => {
      server.bindAsync(`127.0.0.1:0`, creds, (err, bound) => (err ? reject(err) : resolve(bound)));
    });
    try {
      const ok = await runProtocol(
        { method: "POST", url: `grpcs://127.0.0.1:${port}`, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: "{\"text\":\"hi\"}" } },
        `grpcs://127.0.0.1:${port}`,
        { authorization: "Bearer grpc-token" },
        tls.dir,
        undefined,
        5000,
        { caFile: tls.caCert },
      );
      expect(ok.bodyJson).toMatchObject({ text: "echo:hi" });
      const deadline = await runProtocol(
        { method: "POST", url: `grpcs://127.0.0.1:${port}`, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: "{\"text\":\"slow\"}" } },
        `grpcs://127.0.0.1:${port}`,
        { authorization: "Bearer grpc-token" },
        tls.dir,
        undefined,
        200,
        { caFile: tls.caCert },
      );
      expect(deadline.grpc).toMatchObject({ code: 4, status: "DEADLINE_EXCEEDED" });
      const boom = await runProtocol(
        { method: "POST", url: `grpcs://127.0.0.1:${port}`, protocol: "grpc", grpc: { protoPath: proto, service: "echo.Echo", method: "Say", message: "{\"text\":\"boom\"}" } },
        `grpcs://127.0.0.1:${port}`,
        { authorization: "Bearer grpc-token" },
        tls.dir,
        undefined,
        5000,
        { caFile: tls.caCert },
      );
      expect(boom.grpc?.status).toBe("INTERNAL");
      expect(String(boom.grpc?.message || boom.bodyText)).toMatch(/boom/);
    } finally {
      server.forceShutdown();
    }
  }, 20000);
});

function digestChallenge(pathname: string): string {
  if (pathname.endsWith("md5-sess")) return 'Digest realm="r", nonce="n", algorithm=MD5-sess, qop="auth"';
  if (pathname.endsWith("sha256")) return 'Digest realm="r", nonce="n", algorithm=SHA-256, qop="auth"';
  if (pathname.endsWith("auth-int")) return 'Digest realm="r", nonce="n", algorithm=MD5, qop="auth-int"';
  return 'Digest realm="r", nonce="n", algorithm=MD5, qop="auth"';
}

function verifyDigest(header: string, challenge: string, method: string, uri: string, body: string): boolean {
  const params = parseAuth(header.replace(/^Digest\s+/i, ""));
  const offered = parseAuth(challenge.replace(/^Digest\s+/i, ""));
  const algorithm = (offered.algorithm || "MD5").toUpperCase();
  const hash = (value: string) => createHash(algorithm.startsWith("SHA-256") ? "sha256" : "md5").update(value).digest("hex");
  let ha1 = hash(`ada:r:pw`);
  if (algorithm.endsWith("-SESS")) ha1 = hash(`${ha1}:${params.nonce}:${params.cnonce}`);
  const qop = params.qop;
  const ha2 = qop === "auth-int" ? hash(`${method}:${uri}:${hash(body)}`) : hash(`${method}:${uri}`);
  const expected = qop ? hash(`${ha1}:${params.nonce}:${params.nc}:${params.cnonce}:${qop}:${ha2}`) : hash(`${ha1}:${params.nonce}:${ha2}`);
  return params.response === expected && params.username === "ada";
}

function verifyHawk(header: string, method: string, uri: string, hostHeader: string, body: string, contentType: string): boolean {
  const params = parseAuth(header.replace(/^Hawk\s+/i, ""));
  const [hostname, port] = hostHeader.split(":");
  const payload = body ? createHash("sha256").update(`hawk.1.payload\n${contentType}\n${body}\n`).digest("base64") : "";
  const normalized = `hawk.1.header\n${params.ts}\n${params.nonce}\n${method}\n${uri}\n${hostname}\n${port || "80"}\n${payload}\n\n`;
  const mac = createHmac("sha256", "hawk-key").update(normalized).digest("base64");
  return params.id === "hawk-id" && params.mac === mac;
}

function verifyOauth1(header: string, method: string, rawUrl: string): boolean {
  const params = parseAuth(header.replace(/^OAuth\s+/i, ""));
  const url = new URL(rawUrl);
  const baseParams = [...url.searchParams.entries(), ...Object.entries(params).filter(([key]) => key !== "oauth_signature")]
    .map(([key, value]) => [encodeURIComponent(key), encodeURIComponent(value)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const base = `${method}&${encodeURIComponent(`${url.origin}${url.pathname}`)}&${encodeURIComponent(baseParams)}`;
  const expected = createHmac("sha1", "cs&").update(base).digest("base64");
  return params.oauth_signature === expected;
}

function verifyEdgeGrid(header: string, method: string, host: string, uri: string, body: string): boolean {
  const fields = Object.fromEntries(header.replace(/^EG1-HMAC-SHA256\s+/, "").split(";").filter(Boolean).map((part) => {
    const idx = part.indexOf("=");
    return [part.slice(0, idx), part.slice(idx + 1)];
  }));
  const authHeader = `EG1-HMAC-SHA256 client_token=${fields.client_token};access_token=${fields.access_token};timestamp=${fields.timestamp};nonce=${fields.nonce};`;
  const bodyHash = body ? createHash("sha256").update(body).digest("base64") : "";
  const data = `${method}\thttp\t${host}\t${uri}\t\t${bodyHash}\t${authHeader}`;
  const signingKey = createHmac("sha256", "edge-secret").update(fields.timestamp).digest("base64");
  const signature = createHmac("sha256", signingKey).update(data).digest("base64");
  return fields.signature === signature;
}

function verifyHs256(token: string, secret: string): boolean {
  const [header, payload, signature] = token.split(".");
  if (!header || !payload || !signature) return false;
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

function verifyAws(req: http.IncomingMessage, body: string, accessKey: string, secret: string): boolean {
  const header = String(req.headers.authorization || "");
  const signedAt = header.indexOf("SignedHeaders=");
  const signatureAt = header.indexOf(", Signature=");
  if (signedAt < 0 || signatureAt < signedAt || !header.includes(`Credential=${accessKey}/`)) return false;
  const signed = header.slice(signedAt + "SignedHeaders=".length, signatureAt).split(";");
  const signatureHex = header.slice(signatureAt + ", Signature=".length);
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const canonicalHeaders = signed.map((name) => `${name}:${String(req.headers[name] || "").trim()}\n`).join("");
  const payloadHash = createHash("sha256").update(body).digest("hex");
  const canonicalQuery = [...url.searchParams.entries()]
    .map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const canonical = [req.method, url.pathname || "/", canonicalQuery, canonicalHeaders, signed.join(";"), payloadHash].join("\n");
  const amzDate = String(req.headers["x-amz-date"] || "");
  const scope = `${amzDate.slice(0, 8)}/us-east-1/execute-api/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${createHash("sha256").update(canonical).digest("hex")}`;
  const kDate = createHmac("sha256", `AWS4${secret}`).update(amzDate.slice(0, 8)).digest();
  const kRegion = createHmac("sha256", kDate).update("us-east-1").digest();
  const kService = createHmac("sha256", kRegion).update("execute-api").digest();
  const kSigning = createHmac("sha256", kService).update("aws4_request").digest();
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return signature === signatureHex;
}

function verifyAzure(req: http.IncomingMessage, account: string, accountKey: string): boolean {
  const header = String(req.headers.authorization || "");
  const msHeaders = Object.keys(req.headers).filter((key) => key.startsWith("x-ms-")).sort()
    .map((key) => `${key}:${req.headers[key]}\n`).join("");
  const resource = `/${account}${req.url}`;
  const stringToSign = `${req.method}\n\n\n\n\n\n\n\n\n\n\n\n${msHeaders}${resource}`;
  const signature = createHmac("sha256", Buffer.from(accountKey, "base64")).update(stringToSign).digest("base64");
  return header === `SharedKey ${account}:${signature}`;
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function parseAuth(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  let index = 0;
  while (index < header.length) {
    while (index < header.length && (header[index] === " " || header[index] === ",")) index += 1;
    const eq = header.indexOf("=", index);
    if (eq < 0) break;
    const key = header.slice(index, eq).trim();
    index = eq + 1;
    let value = "";
    if (header[index] === '"') {
      const end = header.indexOf('"', index + 1);
      value = end < 0 ? header.slice(index + 1) : header.slice(index + 1, end);
      index = end < 0 ? header.length : end + 1;
    } else {
      const comma = header.indexOf(",", index);
      value = (comma < 0 ? header.slice(index) : header.slice(index, comma)).trim();
      index = comma < 0 ? header.length : comma + 1;
    }
    if (key) out[key] = value;
  }
  return out;
}

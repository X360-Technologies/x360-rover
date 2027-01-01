import { createHmac, generateKeyPairSync } from "node:crypto";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { applyAuth, clearOAuthCache } from "../src/http/auth.js";
import { captureAuthorizationCode } from "../src/http/oauth-callback.js";
import { signJwt } from "../src/http/jwt-sign.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };
const required = process.env.X360_REQUIRE_SERVICES === "1";

function endpoint(name: string): string | undefined {
  const value = process.env[name];
  if (!value && required) throw new Error(`${name} is required for the service verifier job`);
  return value;
}

describe("1.2.2 service verifiers", () => {
  it("signs MinIO requests with SigV4, a session token, and an unsigned payload", async () => {
    const base = endpoint("MINIO_ENDPOINT");
    if (!base) return;
    const accessKeyId = process.env.MINIO_ACCESS_KEY || "minioadmin";
    const secretAccessKey = process.env.MINIO_SECRET_KEY || "minioadmin";
    const root = { accessKeyId, secretAccessKey, region: "us-east-1", service: "s3" };
    await minio(base, "PUT", "/rover122", "", root, [200, 409]);
    await minio(base, "PUT", "/rover122/hello.txt", "hello", root);
    expect(await minio(base, "GET", "/rover122/hello.txt", "", root)).toBe("hello");
    await minio(base, "PUT", "/rover122/unsigned.txt", "payload", { ...root, unsignedPayload: true });
    expect(await minio(base, "GET", "/rover122/unsigned.txt", "", root)).toBe("payload");
    const listed = await minio(base, "GET", "/rover122?prefix=hello.txt&list-type=2", "", root);
    expect(listed).toContain("hello.txt");
    const spaced = await minio(base, "GET", "/rover122?prefix=hello world&list-type=2", "", root);
    expect(spaced).toContain("<KeyCount>0</KeyCount>");

    const form = "Action=AssumeRole&Version=2011-06-15&DurationSeconds=3600&RoleSessionName=rover";
    const stsHeaders: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
    const stsUrl = new URL(`${base}/`);
    await applyAuth({ type: "aws", aws: { ...root, service: "sts" } }, stsHeaders, stsUrl, ctx, { method: "POST", body: form });
    const sts = await fetch(stsUrl, { method: "POST", headers: stsHeaders, body: form });
    const xml = await sts.text();
    expect(sts.status).toBe(200);
    const session = {
      accessKeyId: xmlTag(xml, "AccessKeyId"),
      secretAccessKey: xmlTag(xml, "SecretAccessKey"),
      sessionToken: xmlTag(xml, "SessionToken"),
      region: "us-east-1",
      service: "s3",
    };
    expect(await minio(base, "GET", "/rover122/hello.txt", "", session)).toBe("hello");
  }, 30000);

  it("accepts Azurite SharedKey and SAS requests", async () => {
    const base = endpoint("AZURITE_ENDPOINT");
    if (!base) return;
    const account = process.env.AZURITE_ACCOUNT || "devstoreaccount1";
    const accountKey =
      process.env.AZURITE_ACCOUNT_KEY ||
      "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==";
    const created = await azure(base, "PUT", `/${account}/rover122?restype=container`, account, accountKey);
    expect([201, 409]).toContain(created.status);
    const listed = await azure(base, "GET", `/${account}/rover122?restype=container&comp=list`, account, accountKey);
    expect(listed.status).toBe(200);

    const start = new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const expiry = new Date(Date.now() + 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const version = "2020-12-06";
    const resource = `/blob/${account}/rover122`;
    const stringToSign = ["rl", start, expiry, resource, "", "", "", version, "c", "", "", "", "", "", "", ""].join("\n");
    const sig = createHmac("sha256", Buffer.from(accountKey, "base64")).update(stringToSign, "utf8").digest("base64");
    const sas = new URLSearchParams({ sv: version, st: start, se: expiry, sr: "c", sp: "rl", sig }).toString();
    const sasUrl = new URL(`${base}/${account}/rover122?restype=container&comp=list`);
    const headers: Record<string, string> = {};
    await applyAuth({ type: "azure-storage", azureStorage: { account, sas } }, headers, sasUrl, ctx, { method: "GET" });
    const sasResponse = await fetch(sasUrl, { headers });
    expect(sasResponse.status).toBe(200);
  }, 20000);

  it("runs OIDC discovery and the supported grants against the mock provider", async () => {
    const issuer = endpoint("OIDC_ISSUER");
    if (!issuer) return;
    clearOAuthCache();
    const discovery = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    expect(discovery.status).toBe(200);
    const doc = (await discovery.json()) as {
      token_endpoint: string;
      authorization_endpoint: string;
      device_authorization_endpoint?: string;
    };
    expect(doc.token_endpoint).toBeTruthy();

    const token = async (oauth2: Record<string, unknown>) => {
      clearOAuthCache();
      const headers: Record<string, string> = {};
      await applyAuth({ type: "oauth2", oauth2: oauth2 as never }, headers, new URL(issuer), ctx);
      expect(headers.Authorization?.startsWith("Bearer ")).toBe(true);
      return headers.Authorization!.slice("Bearer ".length);
    };

    const client = { accessTokenUrl: doc.token_endpoint, clientId: "rover", clientSecret: "rover-secret", scope: "openid" };
    await token({ ...client, grantType: "client_credentials" });

    const capture = () =>
      captureAuthorizationCode({
        authorizationUrl: doc.authorization_endpoint,
        clientId: "rover",
        scope: "openid",
        onReady: (info) => {
          void fetch(info.authorizeUrl, { redirect: "follow" });
        },
      });
    const captured = await capture();
    expect(captured.code).toBeTruthy();
    await token({
      ...client,
      grantType: "authorization_code",
      code: captured.code,
      redirectUri: captured.redirectUri,
      codeVerifier: captured.codeVerifier,
    });

    const refreshCapture = await capture();
    const issued = await fetch(doc.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "rover",
        client_secret: "rover-secret",
        code: refreshCapture.code,
        redirect_uri: refreshCapture.redirectUri,
        code_verifier: refreshCapture.codeVerifier,
      }),
    });
    const issuedText = await issued.text();
    expect(issued.status, issuedText).toBe(200);
    const issuedJson = JSON.parse(issuedText) as { refresh_token?: string; access_token?: string };
    expect(issuedJson.refresh_token, issuedText).toBeTruthy();
    expect(issuedJson.access_token, issuedText).toBeTruthy();
    await token({ ...client, grantType: "refresh_token", refreshToken: issuedJson.refresh_token });

    const assertion = signJwt({ iss: "rover", sub: "rover", aud: doc.token_endpoint, scope: "openid" }, "HS256", "rover-secret");
    await token({ ...client, grantType: "jwt_bearer", assertion });
    await token({
      ...client,
      grantType: "token_exchange",
      subjectToken: issuedJson.access_token,
      subjectTokenType: "urn:ietf:params:oauth:token-type:access_token",
    });

    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await token({
      grantType: "client_credentials",
      accessTokenUrl: doc.token_endpoint,
      clientId: "rover",
      clientSecret: "",
      scope: "openid",
      clientAuthentication: "private_key_jwt",
      privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    });

    if (doc.device_authorization_endpoint) {
      await token({
        ...client,
        grantType: "device_code",
        deviceAuthorizationUrl: doc.device_authorization_endpoint,
      });
    } else {
      const device = await startDeviceServer();
      try {
        await token({
          grantType: "device_code",
          accessTokenUrl: `${device.url}/token`,
          deviceAuthorizationUrl: `${device.url}/device`,
          clientId: "rover",
          clientSecret: "rover-secret",
        });
      } finally {
        await device.close();
      }
    }
  }, 30000);
});

async function minio(
  base: string,
  method: string,
  path: string,
  body: string,
  aws: { accessKeyId: string; secretAccessKey: string; region: string; service: string; sessionToken?: string; unsignedPayload?: boolean },
  ok: number[] = [],
): Promise<string> {
  const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
  const headers: Record<string, string> = {};
  await applyAuth({ type: "aws", aws }, headers, url, ctx, { method, body });
  const response = await fetch(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body });
  const text = await response.text();
  if (!response.ok && !ok.includes(response.status)) {
    throw new Error(`MinIO ${method} ${path} failed (${response.status}): ${text.slice(0, 240)}`);
  }
  return text;
}

async function azure(base: string, method: string, path: string, account: string, accountKey: string): Promise<Response> {
  const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
  const headers: Record<string, string> = {};
  await applyAuth({ type: "azure-storage", azureStorage: { account, accountKey } }, headers, url, ctx, { method });
  return fetch(url, { method, headers });
}

function xmlTag(xml: string, tag: string): string {
  const start = xml.indexOf(`<${tag}>`);
  const end = xml.indexOf(`</${tag}>`);
  if (start < 0 || end < 0) throw new Error(`STS response missing ${tag}`);
  return xml.slice(start + tag.length + 2, end);
}

function startDeviceServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/device") {
      res.end(JSON.stringify({ device_code: "device-122", interval: 1 }));
      return;
    }
    res.end(JSON.stringify({ access_token: "device-token", expires_in: 60 }));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done, fail) => {
            server.closeAllConnections();
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}

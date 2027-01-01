import { createSign, randomBytes } from "node:crypto";
import {
  protocolHmac,
  protocolHmacBase64,
  protocolHmacHex,
  protocolSha1Base64,
  protocolSha256Base64,
  protocolSha256Hex,
} from "./protocol-crypto.js";
import { captureAuthorizationCode } from "./oauth-callback.js";
import { redactText } from "../security/redact.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AuthConfig } from "../types.js";
import { interpolate, type ResolveContext } from "../vars/resolve.js";
import { RoverError } from "../errors.js";
import { signJwt } from "./jwt-sign.js";
import { ntlmType1 } from "./ntlm.js";

const execFileAsync = promisify(execFile);
const tokenCache = new Map<string, { token: string; refreshToken?: string; expiresAt: number; idToken?: string }>();

export interface AuthApplyResult {
  warnings: string[];
  idToken?: string;
}

export async function applyAuth(
  auth: AuthConfig | undefined,
  headers: Record<string, string>,
  url: URL,
  ctx: ResolveContext,
  request: { method?: string; body?: string } = {},
): Promise<AuthApplyResult> {
  const warnings: string[] = [];
  if (!auth || auth.type === "none" || auth.type === "inherit") return { warnings };

  if (auth.type === "bearer") {
    const token = interpolate(auth.token || "", ctx);
    if (token) headers.Authorization = `Bearer ${token}`;
    return { warnings };
  }
  if (auth.type === "basic") {
    const username = interpolate(auth.username || "", ctx);
    const password = interpolate(auth.password || "", ctx);
    headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
    return { warnings };
  }
  if (auth.type === "apikey") {
    const key = interpolate(auth.key || "", ctx);
    const value = interpolate(auth.value || "", ctx);
    if (!key) return { warnings };
    if (auth.in === "query") url.searchParams.set(key, value);
    else if (auth.in === "cookie") headers.Cookie = appendCookie(headers.Cookie, `${key}=${value}`);
    else headers[key] = value;
    return { warnings };
  }
  if (auth.type === "digest" || auth.type === "ntlm") return { warnings };
  if (auth.type === "oauth1") {
    headers.Authorization = signOauth1(auth, url, ctx, request);
    return { warnings };
  }
  if (auth.type === "oauth2") {
    if ((auth.oauth2?.grantType || "") === "implicit") {
      warnings.push("Implicit grant is legacy. Prefer authorization code with PKCE.");
    }
    const token = await fetchOAuthToken(auth, ctx);
    headers.Authorization = `Bearer ${token.token}`;
    return { warnings, idToken: token.idToken };
  }
  if (auth.type === "aws") {
    signAws(auth, headers, url, ctx, request);
    return { warnings };
  }
  if (auth.type === "azure") {
    headers.Authorization = `Bearer ${await azureToken(auth, ctx)}`;
    return { warnings };
  }
  if (auth.type === "azure-storage") {
    signAzureStorage(auth, headers, url, ctx, request);
    return { warnings };
  }
  if (auth.type === "google") {
    headers.Authorization = `Bearer ${await googleToken(auth, ctx)}`;
    return { warnings };
  }
  if (auth.type === "hawk") {
    headers.Authorization = signHawk(auth, headers, url, ctx, request);
    return { warnings };
  }
  if (auth.type === "edgegrid") {
    headers.Authorization = signEdgeGrid(auth, headers, url, ctx, request);
    return { warnings };
  }
  if (auth.type === "negotiate") {
    const supplied = interpolate(auth.negotiate?.token || auth.token || "", ctx);
    const service = interpolate(auth.negotiate?.service || `HTTP@${url.hostname}`, ctx);
    const { negotiateToken } = await import("./negotiate.js");
    const result = await negotiateToken(service, supplied || undefined);
    if (result.token) headers.Authorization = `Negotiate ${result.token}`;
    if (result.warning) warnings.push(result.warning);
    return { warnings };
  }
  if (auth.type === "jwt") {
    const jwt = auth.jwt || { claims: {} };
    const now = Math.floor(Date.now() / 1000);
    const claims = { iat: now, exp: now + (jwt.expiresInSec || 3600), ...(jwt.claims || {}) };
    const alg = jwt.algorithm || (jwt.privateKey ? "RS256" : "HS256");
    const key = interpolate(jwt.privateKey || jwt.secret || auth.token || "", ctx);
    const token = signJwt(claims, alg, key);
    const name = jwt.headerName || "Authorization";
    if (jwt.in === "query") url.searchParams.set(name, token);
    else headers[name] = `${jwt.prefix ?? (name === "Authorization" ? "Bearer " : "")}${token}`;
    return { warnings };
  }
  if (auth.type === "asap") {
    const asap = auth.asap;
    if (!asap) throw new RoverError("X360_CONFIG", "ASAP auth needs issuer, audience, key id, and private key");
    const now = Math.floor(Date.now() / 1000);
    const token = signJwt(
      {
        iss: interpolate(asap.issuer, ctx),
        aud: interpolate(asap.audience, ctx),
        sub: interpolate(asap.subject || asap.issuer, ctx),
        iat: now,
        exp: now + (asap.expiresInSec || 60),
        jti: randomBytes(8).toString("hex"),
      },
      "RS256",
      interpolate(asap.privateKey, ctx),
      { kid: interpolate(asap.keyId, ctx) },
    );
    headers.Authorization = `Bearer ${token}`;
    return { warnings };
  }
  if (auth.type === "cookie") {
    headers.Cookie = appendCookie(headers.Cookie, interpolate(auth.cookie?.cookie || auth.value || "", ctx));
    return { warnings };
  }
  if (auth.type === "custom") {
    for (const [key, value] of Object.entries(auth.custom?.headers || {})) headers[key] = interpolate(value, ctx);
    for (const [key, value] of Object.entries(auth.custom?.query || {})) url.searchParams.set(key, interpolate(value, ctx));
    return { warnings };
  }
  warnings.push(`Unsupported auth type ${auth.type}`);
  return { warnings };
}

export function ntlmAuthorization(): string {
  return `NTLM ${ntlmType1()}`;
}

/** Fetch or reuse an OAuth token. The caller must not log or display the token. */
export async function obtainOAuthToken(auth: AuthConfig, ctx: ResolveContext): Promise<{ obtained: true; expiresAt?: number }> {
  await fetchOAuthToken(auth, ctx);
  return { obtained: true };
}

async function fetchOAuthToken(auth: AuthConfig, ctx: ResolveContext): Promise<{ token: string; idToken?: string }> {
  const oauth = await withDiscovery(auth, ctx);
  if (oauth.grantType === "implicit") {
    const token = interpolate(auth.token || "", ctx);
    if (!token) throw new RoverError("X360_OAUTH", "Implicit grant needs a token captured from the redirect.");
    return { token };
  }
  if (!oauth.accessTokenUrl || !oauth.clientId) throw new RoverError("X360_OAUTH", "OAuth2 requires accessTokenUrl and clientId");
  const tokenUrl = interpolate(oauth.accessTokenUrl, ctx);
  const clientId = interpolate(oauth.clientId, ctx);
  const clientSecret = interpolate(oauth.clientSecret || "", ctx);
  const scope = oauth.scope ? interpolate(oauth.scope, ctx) : "";
  const grant = oauth.grantType || "client_credentials";
  const cacheKey = `${oauth.cacheKey || ""}|${tokenUrl}|${clientId}|${scope}|${grant}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 5000) return { token: cached.token, idToken: cached.idToken };
  if (cached?.refreshToken) {
    return requestToken(tokenUrl, clientId, clientSecret, oauth, { grant_type: "refresh_token", refresh_token: cached.refreshToken }, cacheKey, ctx);
  }
  if (grant === "device_code") return deviceCode(oauth, clientId, clientSecret, scope, cacheKey, ctx);
  const fields: Record<string, string> = { grant_type: grant === "jwt_bearer" ? "urn:ietf:params:oauth:grant-type:jwt-bearer" : grant === "token_exchange" ? "urn:ietf:params:oauth:grant-type:token-exchange" : grant };
  if (scope) fields.scope = scope;
  if (oauth.audience) fields.audience = interpolate(oauth.audience, ctx);
  if (oauth.resource) fields.resource = interpolate(oauth.resource, ctx);
  if (grant === "password") {
    fields.username = interpolate(oauth.username || "", ctx);
    fields.password = interpolate(oauth.password || "", ctx);
  } else if (grant === "authorization_code") {
    let code = interpolate(oauth.code || "", ctx);
    let redirectUri = interpolate(oauth.redirectUri || "", ctx);
    let verifier = oauth.codeVerifier ? interpolate(oauth.codeVerifier, ctx) : "";
    if (!code) {
      const captured = await captureAuthorizationCode({
        authorizationUrl: interpolate(oauth.authorizationUrl || "", ctx),
        clientId,
        scope,
        redirectUri: redirectUri || undefined,
      });
      code = captured.code;
      redirectUri = captured.redirectUri;
      verifier = captured.codeVerifier;
    }
    fields.code = code;
    fields.redirect_uri = redirectUri;
    if (verifier) fields.code_verifier = verifier;
  } else if (grant === "refresh_token") {
    fields.refresh_token = interpolate(oauth.refreshToken || "", ctx);
  } else if (grant === "jwt_bearer") {
    fields.assertion = oauth.assertion ? interpolate(oauth.assertion, ctx) : clientAssertion(oauth, clientId, tokenUrl, ctx);
  } else if (grant === "token_exchange") {
    fields.subject_token = interpolate(oauth.subjectToken || "", ctx);
    fields.subject_token_type = oauth.subjectTokenType || "urn:ietf:params:oauth:token-type:access_token";
    if (oauth.actorToken) fields.actor_token = interpolate(oauth.actorToken, ctx);
  }
  for (const [key, value] of Object.entries(oauth.extraParams || {})) fields[key] = interpolate(value, ctx);
  return requestToken(tokenUrl, clientId, clientSecret, oauth, fields, cacheKey, ctx);
}

async function withDiscovery(auth: AuthConfig, ctx: ResolveContext): Promise<NonNullable<AuthConfig["oauth2"]>> {
  const oauth = { ...(auth.oauth2 || { accessTokenUrl: "", clientId: "", clientSecret: "" }) };
  if (!oauth.discoveryUrl) return oauth;
  const discovery = interpolate(oauth.discoveryUrl, ctx).replace(/\/$/, "");
  const url = discovery.endsWith("/.well-known/openid-configuration") ? discovery : `${discovery}/.well-known/openid-configuration`;
  const res = await fetch(url);
  if (!res.ok) throw new RoverError("X360_OAUTH", `OpenID discovery failed (${res.status})`);
  const doc = (await res.json()) as { token_endpoint?: string; authorization_endpoint?: string; device_authorization_endpoint?: string };
  oauth.accessTokenUrl = oauth.accessTokenUrl || doc.token_endpoint || "";
  oauth.authorizationUrl = oauth.authorizationUrl || doc.authorization_endpoint;
  oauth.deviceAuthorizationUrl = oauth.deviceAuthorizationUrl || doc.device_authorization_endpoint;
  return oauth;
}

async function deviceCode(
  oauth: NonNullable<AuthConfig["oauth2"]>,
  clientId: string,
  clientSecret: string,
  scope: string,
  cacheKey: string,
  ctx: ResolveContext,
): Promise<{ token: string; idToken?: string }> {
  const deviceUrl = interpolate(oauth.deviceAuthorizationUrl || "", ctx);
  if (!deviceUrl) throw new RoverError("X360_OAUTH", "Device code grant needs deviceAuthorizationUrl");
  const body = new URLSearchParams({ client_id: clientId });
  if (scope) body.set("scope", scope);
  const started = await fetch(deviceUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const doc = (await started.json()) as { device_code?: string; interval?: number; verification_uri?: string; user_code?: string };
  if (!doc.device_code) throw new RoverError("X360_OAUTH", "Device authorization response missing device_code");
  const tokenUrl = interpolate(oauth.accessTokenUrl, ctx);
  for (let i = 0; i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, doc.interval || 1) * 10));
    try {
      return await requestToken(tokenUrl, clientId, clientSecret, oauth, {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: doc.device_code,
      }, cacheKey, ctx);
    } catch (err) {
      if (!(err instanceof RoverError) || !/authorization_pending|slow_down/.test(err.message)) throw err;
    }
  }
  throw new RoverError("X360_OAUTH", "Device code authorization timed out");
}

async function requestToken(
  tokenUrl: string,
  clientId: string,
  clientSecret: string,
  oauth: NonNullable<AuthConfig["oauth2"]>,
  fields: Record<string, string>,
  cacheKey: string,
  ctx: ResolveContext,
): Promise<{ token: string; idToken?: string }> {
  const body = new URLSearchParams(fields);
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const mode = oauth.clientAuthentication || "body";
  if (mode === "header") headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
  else if (mode === "private_key_jwt" || mode === "client_secret_jwt") {
    body.set("client_id", clientId);
    body.set("client_assertion_type", "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    body.set("client_assertion", clientAssertion(oauth, clientId, tokenUrl, ctx, mode === "client_secret_jwt" ? "HS256" : "RS256"));
  } else if (mode !== "mtls") {
    body.set("client_id", clientId);
    if (clientSecret) body.set("client_secret", clientSecret);
  } else body.set("client_id", clientId);

  const res = await fetch(tokenUrl, { method: "POST", headers, body });
  const text = await res.text();
  if (!res.ok) throw new RoverError("X360_OAUTH", `OAuth2 token request failed (${res.status}): ${redactText(text.slice(0, 300))}`);
  let json: { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new RoverError("X360_OAUTH", "OAuth2 token response was not JSON");
  }
  if (!json.access_token) throw new RoverError("X360_OAUTH", "OAuth2 token response missing access_token");
  tokenCache.set(cacheKey, {
    token: json.access_token,
    refreshToken: json.refresh_token,
    idToken: json.id_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  });
  return { token: json.access_token, idToken: json.id_token };
}

function clientAssertion(oauth: NonNullable<AuthConfig["oauth2"]>, clientId: string, audience: string, ctx: ResolveContext, alg = "RS256"): string {
  const now = Math.floor(Date.now() / 1000);
  const key = interpolate(alg.startsWith("HS") ? oauth.clientSecret : oauth.privateKey || "", ctx);
  return signJwt({ iss: clientId, sub: clientId, aud: audience, iat: now, exp: now + 300, jti: randomBytes(8).toString("hex") }, alg, key);
}

function signOauth1(auth: AuthConfig, url: URL, ctx: ResolveContext, request: { method?: string; body?: string }): string {
  const oauth = auth.oauth1;
  if (!oauth) throw new RoverError("X360_CONFIG", "OAuth 1.0a settings are missing");
  const method = oauth.signatureMethod || "HMAC-SHA1";
  const params: Record<string, string> = {
    oauth_consumer_key: interpolate(oauth.consumerKey, ctx),
    oauth_nonce: randomBytes(8).toString("hex"),
    oauth_signature_method: method,
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: "1.0",
  };
  if (oauth.token) params.oauth_token = interpolate(oauth.token, ctx);
  if (oauth.bodyHash && request.body) {
    params.oauth_body_hash = method.includes("SHA256") ? protocolSha256Base64(request.body) : protocolSha1Base64(request.body);
  }
  const baseParams = [...url.searchParams.entries(), ...Object.entries(params)]
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = `${(request.method || "GET").toUpperCase()}&${encode(`${url.origin}${url.pathname}`)}&${encode(baseParams)}`;
  const consumer = encode(interpolate(oauth.consumerSecret, ctx));
  const tokenSecret = encode(interpolate(oauth.tokenSecret || "", ctx));
  let signature = "";
  if (method === "PLAINTEXT") signature = `${consumer}&${tokenSecret}`;
  else if (method.startsWith("RSA")) {
    const alg = method === "RSA-SHA256" ? "RSA-SHA256" : "RSA-SHA1";
    signature = createSign(alg).update(base).sign(interpolate(oauth.privateKey || "", ctx), "base64");
  } else {
    const hash = method === "HMAC-SHA256" ? "sha256" : "sha1";
    signature = protocolHmacBase64(hash, `${consumer}&${tokenSecret}`, base);
  }
  params.oauth_signature = signature;
  const rendered = Object.entries(params).map(([k, v]) => `${encode(k)}="${encode(v)}"`).join(", ");
  return oauth.realm ? `OAuth realm="${oauth.realm}", ${rendered}` : `OAuth ${rendered}`;
}

function signAws(auth: AuthConfig, headers: Record<string, string>, url: URL, ctx: ResolveContext, request: { method?: string; body?: string }): void {
  const aws = auth.aws;
  if (!aws) throw new RoverError("X360_CONFIG", "AWS auth settings are missing");
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const region = interpolate(aws.region, ctx);
  const service = interpolate(aws.service, ctx);
  const payloadHash = aws.unsignedPayload ? "UNSIGNED-PAYLOAD" : protocolSha256Hex(request.body || "");
  headers.Host = url.host;
  headers["X-Amz-Date"] = amzDate;
  headers["X-Amz-Content-Sha256"] = payloadHash;
  if (aws.sessionToken) headers["X-Amz-Security-Token"] = interpolate(aws.sessionToken, ctx);
  const signed = Object.keys(headers).map((key) => key.toLowerCase()).sort();
  const canonicalHeaders = signed.map((key) => `${key}:${String(headerValue(headers, key)).trim()}\n`).join("");
  const canonical = [
    (request.method || "GET").toUpperCase(),
    url.pathname || "/",
    awsCanonicalQuery(url),
    canonicalHeaders,
    signed.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${protocolSha256Hex(canonical)}`;
  const kDate = protocolHmac("sha256", `AWS4${interpolate(aws.secretAccessKey, ctx)}`, date);
  const kRegion = protocolHmac("sha256", kDate, region);
  const kService = protocolHmac("sha256", kRegion, service);
  const kSigning = protocolHmac("sha256", kService, "aws4_request");
  const signature = protocolHmacHex("sha256", kSigning, stringToSign);
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${interpolate(aws.accessKeyId, ctx)}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`;
}

async function azureToken(auth: AuthConfig, ctx: ResolveContext): Promise<string> {
  const azure = auth.azure || {};
  const mode = azure.mode || "client_credentials";
  if (mode === "azure_cli") {
    try {
      const { stdout } = await execFileAsync("az", ["account", "get-access-token", "--query", "accessToken", "-o", "tsv"]);
      if (!stdout.trim()) throw new Error("empty token");
      return stdout.trim();
    } catch {
      throw new RoverError("X360_CONFIG", "Azure CLI credential failed. Fix: install Azure CLI and run az login, or use client credentials.");
    }
  }
  if (mode === "managed_identity") {
    const endpoint = process.env.IDENTITY_ENDPOINT || "http://169.254.169.254/metadata/identity/oauth2/token";
    const resource = interpolate(azure.scope || "https://management.azure.com/", ctx);
    const url = process.env.IDENTITY_ENDPOINT
      ? `${endpoint}?api-version=2019-08-01&resource=${encodeURIComponent(resource)}`
      : `${endpoint}?api-version=2018-02-01&resource=${encodeURIComponent(resource)}`;
    try {
      const res = await fetch(url, { headers: { Metadata: "true", ...(process.env.IDENTITY_HEADER ? { "X-IDENTITY-HEADER": process.env.IDENTITY_HEADER } : {}) } });
      const json = (await res.json()) as { access_token?: string };
      if (!json.access_token) throw new Error("missing token");
      return json.access_token;
    } catch {
      throw new RoverError("X360_CONFIG", "Managed identity is not available. Fix: run on Azure with a managed identity, or set IDENTITY_ENDPOINT for the local identity service.");
    }
  }
  const tenant = interpolate(azure.tenantId || "common", ctx);
  return (await fetchOAuthToken({
    type: "oauth2",
    oauth2: {
      grantType: mode === "authorization_code" ? "authorization_code" : mode === "device_code" ? "device_code" : "client_credentials",
      accessTokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
      deviceAuthorizationUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/devicecode`,
      clientId: interpolate(azure.clientId || "", ctx),
      clientSecret: interpolate(azure.clientSecret || "", ctx),
      scope: interpolate(azure.scope || "https://management.azure.com/.default", ctx),
      code: azure.code,
      redirectUri: azure.redirectUri,
    },
  }, ctx)).token;
}

function awsCanonicalQuery(url: URL): string {
  return [...url.searchParams.entries()]
    .map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function signAzureStorage(auth: AuthConfig, headers: Record<string, string>, url: URL, ctx: ResolveContext, request: { method?: string }): void {
  const storage = auth.azureStorage;
  if (!storage) throw new RoverError("X360_CONFIG", "Azure Storage auth settings are missing");
  if (storage.sas) {
    const sas = interpolate(storage.sas, ctx).replace(/^\?/, "");
    for (const pair of sas.split("&")) {
      const [key, value] = pair.split("=");
      if (key) url.searchParams.set(key, decodeURIComponent(value || ""));
    }
    return;
  }
  const account = interpolate(storage.account, ctx);
  const date = new Date().toUTCString();
  headers["x-ms-date"] = date;
  headers["x-ms-version"] = headers["x-ms-version"] || "2023-11-03";
  const msHeaders = Object.keys(headers).filter((key) => key.toLowerCase().startsWith("x-ms-")).sort()
    .map((key) => `${key.toLowerCase()}:${headerValue(headers, key)}\n`).join("");
  const resource = `/${account}${url.pathname}${[...url.searchParams.entries()].sort().map(([k, v]) => `\n${k}:${v}`).join("")}`;
  const stringToSign = `${(request.method || "GET").toUpperCase()}\n\n\n\n\n\n\n\n\n\n\n\n${msHeaders}${resource}`;
  const signature = protocolHmacBase64("sha256", Buffer.from(interpolate(storage.accountKey || "", ctx), "base64"), stringToSign);
  headers.Authorization = `SharedKey ${account}:${signature}`;
}

async function googleToken(auth: AuthConfig, ctx: ResolveContext): Promise<string> {
  const google = auth.google || {};
  if (google.mode === "access_token" || google.accessToken) return interpolate(google.accessToken || auth.token || "", ctx);
  if (google.mode === "gcloud") {
    try {
      const { stdout } = await execFileAsync("gcloud", ["auth", "print-access-token"]);
      if (!stdout.trim()) throw new Error("empty token");
      return stdout.trim();
    } catch {
      throw new RoverError("X360_CONFIG", "gcloud credential failed. Fix: install the Google Cloud CLI and run gcloud auth login, or set a service account.");
    }
  }
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = interpolate(google.tokenUri || "https://oauth2.googleapis.com/token", ctx);
  const assertion = signJwt({
    iss: interpolate(google.clientEmail || "", ctx),
    scope: interpolate(google.scope || "https://www.googleapis.com/auth/cloud-platform", ctx),
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }, "RS256", interpolate(google.privateKey || "", ctx));
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  const res = await fetch(tokenUri, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new RoverError("X360_CONFIG", "Google token response missing access_token");
  return json.access_token;
}

function signHawk(auth: AuthConfig, headers: Record<string, string>, url: URL, ctx: ResolveContext, request: { method?: string; body?: string }): string {
  const hawk = auth.hawk;
  if (!hawk) throw new RoverError("X360_CONFIG", "Hawk settings are missing");
  const ts = Math.floor(Date.now() / 1000);
  const nonce = randomBytes(4).toString("hex");
  const alg = hawk.algorithm || "sha256";
  const payload = request.body
    ? alg === "sha1"
      ? protocolSha1Base64(`hawk.1.payload\n${headers["Content-Type"] || ""}\n${request.body}\n`)
      : protocolSha256Base64(`hawk.1.payload\n${headers["Content-Type"] || ""}\n${request.body}\n`)
    : "";
  const normalized = `hawk.1.header\n${ts}\n${nonce}\n${(request.method || "GET").toUpperCase()}\n${url.pathname}${url.search}\n${url.hostname}\n${url.port || (url.protocol === "https:" ? "443" : "80")}\n${payload}\n\n`;
  const mac = protocolHmacBase64(alg === "sha1" ? "sha1" : "sha256", interpolate(hawk.key, ctx), normalized);
  return `Hawk id="${interpolate(hawk.id, ctx)}", ts="${ts}", nonce="${nonce}", mac="${mac}"${payload ? `, hash="${payload}"` : ""}`;
}

function signEdgeGrid(auth: AuthConfig, headers: Record<string, string>, url: URL, ctx: ResolveContext, request: { method?: string; body?: string }): string {
  const edge = auth.edgegrid;
  if (!edge) throw new RoverError("X360_CONFIG", "EdgeGrid settings are missing");
  const timestamp = `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}+0000`;
  const nonce = randomBytes(8).toString("hex");
  const clientToken = interpolate(edge.clientToken, ctx);
  const accessToken = interpolate(edge.accessToken, ctx);
  const authHeader = `EG1-HMAC-SHA256 client_token=${clientToken};access_token=${accessToken};timestamp=${timestamp};nonce=${nonce};`;
  const bodyHash = request.body ? protocolSha256Base64(request.body) : "";
  const scheme = url.protocol.replace(":", "") || "https";
  const data = `${(request.method || "GET").toUpperCase()}\t${scheme}\t${url.host}\t${url.pathname}${url.search}\t\t${bodyHash}\t${authHeader}`;
  const signingKey = protocolHmacBase64("sha256", interpolate(edge.clientSecret, ctx), timestamp);
  const signature = protocolHmacBase64("sha256", signingKey, data);
  return `${authHeader}signature=${signature}`;
}

function appendCookie(existing: string | undefined, next: string): string {
  if (!next) return existing || "";
  return existing ? `${existing}; ${next}` : next;
}

function headerValue(headers: Record<string, string>, lower: string): string {
  const key = Object.keys(headers).find((item) => item.toLowerCase() === lower);
  return key ? headers[key] : "";
}

function encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function clearOAuthCache(): void {
  tokenCache.clear();
}

export function cachedIdToken(cacheKey: string): string | undefined {
  return tokenCache.get(cacheKey)?.idToken;
}

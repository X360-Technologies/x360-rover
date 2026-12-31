import type { AuthConfig } from "../types.js";
import { interpolate, type ResolveContext } from "../vars/resolve.js";
import { RoverError } from "../errors.js";

const tokenCache = new Map<string, { token: string; refreshToken?: string; expiresAt: number }>();

export async function applyAuth(
  auth: AuthConfig | undefined,
  headers: Record<string, string>,
  url: URL,
  ctx: ResolveContext,
): Promise<void> {
  if (!auth || auth.type === "none" || auth.type === "inherit") return;

  if (auth.type === "bearer") {
    const token = interpolate(auth.token || "", ctx);
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return;
  }

  if (auth.type === "basic") {
    const username = interpolate(auth.username || "", ctx);
    const password = interpolate(auth.password || "", ctx);
    const encoded = Buffer.from(`${username}:${password}`, "utf8").toString("base64");
    headers["Authorization"] = `Basic ${encoded}`;
    return;
  }

  if (auth.type === "apikey") {
    const key = interpolate(auth.key || "", ctx);
    const value = interpolate(auth.value || "", ctx);
    if (!key) return;
    if ((auth.in || "header") === "query") url.searchParams.set(key, value);
    else headers[key] = value;
    return;
  }

  if (auth.type === "digest") return;

  if (auth.type === "oauth2") {
    const token = await fetchOAuthToken(auth, ctx);
    headers["Authorization"] = `Bearer ${token}`;
  }
}

async function fetchOAuthToken(auth: AuthConfig, ctx: ResolveContext): Promise<string> {
  const oauth = auth.oauth2;
  if (!oauth?.accessTokenUrl || !oauth.clientId) {
    throw new RoverError("X360_OAUTH", "OAuth2 requires accessTokenUrl and clientId");
  }
  const tokenUrl = interpolate(oauth.accessTokenUrl, ctx);
  const clientId = interpolate(oauth.clientId, ctx);
  const clientSecret = interpolate(oauth.clientSecret || "", ctx);
  const scope = oauth.scope ? interpolate(oauth.scope, ctx) : "";
  const grant = oauth.grantType || "client_credentials";
  const cacheKey = `${tokenUrl}|${clientId}|${scope}|${grant}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 5000) return cached.token;
  if (cached?.refreshToken) {
    return requestToken(tokenUrl, clientId, clientSecret, oauth.clientAuthentication, {
      grant_type: "refresh_token",
      refresh_token: cached.refreshToken,
    }, cacheKey);
  }

  const fields: Record<string, string> = { grant_type: grant };
  if (scope) fields.scope = scope;
  if (grant === "password") {
    fields.username = interpolate(oauth.username || "", ctx);
    fields.password = interpolate(oauth.password || "", ctx);
  } else if (grant === "authorization_code") {
    fields.code = interpolate(oauth.code || "", ctx);
    fields.redirect_uri = interpolate(oauth.redirectUri || "", ctx);
    if (oauth.codeVerifier) fields.code_verifier = interpolate(oauth.codeVerifier, ctx);
  } else if (grant === "refresh_token") {
    fields.refresh_token = interpolate(oauth.refreshToken || "", ctx);
  }
  return requestToken(tokenUrl, clientId, clientSecret, oauth.clientAuthentication, fields, cacheKey);
}

async function requestToken(
  tokenUrl: string,
  clientId: string,
  clientSecret: string,
  clientAuthentication: "body" | "header" | undefined,
  fields: Record<string, string>,
  cacheKey: string,
): Promise<string> {
  const body = new URLSearchParams(fields);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  if ((clientAuthentication || "body") === "header") {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
  } else {
    body.set("client_id", clientId);
    body.set("client_secret", clientSecret);
  }

  const res = await fetch(tokenUrl, { method: "POST", headers, body });
  const text = await res.text();
  if (!res.ok) {
    throw new RoverError("X360_OAUTH", `OAuth2 token request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  let json: { access_token?: string; refresh_token?: string; expires_in?: number };
  try {
    json = JSON.parse(text) as { access_token?: string; refresh_token?: string; expires_in?: number };
  } catch {
    throw new RoverError("X360_OAUTH", "OAuth2 token response was not JSON");
  }
  if (!json.access_token) throw new RoverError("X360_OAUTH", "OAuth2 token response missing access_token");
  const ttlMs = (json.expires_in ?? 3600) * 1000;
  tokenCache.set(cacheKey, {
    token: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + ttlMs,
  });
  return json.access_token;
}

export function clearOAuthCache(): void {
  tokenCache.clear();
}

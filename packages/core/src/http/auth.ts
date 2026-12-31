import type { AuthConfig } from "../types.js";
import { interpolate, type ResolveContext } from "../vars/resolve.js";
import { RoverError } from "../errors.js";

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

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

  if (auth.type === "digest") {
    return;
  }

  if (auth.type === "oauth2") {
    const token = await fetchClientCredentialsToken(auth, ctx);
    headers["Authorization"] = `Bearer ${token}`;
  }
}

async function fetchClientCredentialsToken(
  auth: AuthConfig,
  ctx: ResolveContext,
): Promise<string> {
  const oauth = auth.oauth2;
  if (!oauth?.accessTokenUrl || !oauth.clientId) {
    throw new RoverError("X360_OAUTH", "OAuth2 client credentials requires accessTokenUrl and clientId");
  }
  const tokenUrl = interpolate(oauth.accessTokenUrl, ctx);
  const clientId = interpolate(oauth.clientId, ctx);
  const clientSecret = interpolate(oauth.clientSecret || "", ctx);
  const scope = oauth.scope ? interpolate(oauth.scope, ctx) : "";
  const cacheKey = `${tokenUrl}|${clientId}|${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 5000) return cached.token;

  const body = new URLSearchParams();
  body.set("grant_type", "client_credentials");
  if (scope) body.set("scope", scope);

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };

  if ((oauth.clientAuthentication || "body") === "header") {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
    headers.Authorization = `Basic ${basic}`;
  } else {
    body.set("client_id", clientId);
    body.set("client_secret", clientSecret);
  }

  const res = await fetch(tokenUrl, { method: "POST", headers, body });
  const text = await res.text();
  if (!res.ok) {
    throw new RoverError("X360_OAUTH", `OAuth2 token request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  let json: { access_token?: string; expires_in?: number };
  try {
    json = JSON.parse(text) as { access_token?: string; expires_in?: number };
  } catch {
    throw new RoverError("X360_OAUTH", "OAuth2 token response was not JSON");
  }
  if (!json.access_token) throw new RoverError("X360_OAUTH", "OAuth2 token response missing access_token");
  const ttlMs = (json.expires_in ?? 3600) * 1000;
  tokenCache.set(cacheKey, { token: json.access_token, expiresAt: Date.now() + ttlMs });
  return json.access_token;
}

export function clearOAuthCache(): void {
  tokenCache.clear();
}

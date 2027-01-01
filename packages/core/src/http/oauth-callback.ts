import http from "node:http";
import { randomBytes } from "node:crypto";
import { RoverError } from "../errors.js";
import { createPkce } from "./pkce.js";

const CALLBACK_TTL_MS = 120_000;

export interface OAuthCallbackRequest {
  authorizationUrl: string;
  clientId: string;
  scope?: string;
  redirectUri?: string;
  timeoutMs?: number;
  onReady?: (info: { redirectUri: string; state: string; authorizeUrl: string }) => void;
}

export interface OAuthCallbackResult {
  code: string;
  state: string;
  redirectUri: string;
  codeVerifier: string;
}

export async function captureAuthorizationCode(request: OAuthCallbackRequest): Promise<OAuthCallbackResult> {
  if (!request.authorizationUrl) {
    throw new RoverError(
      "X360_OAUTH",
      "Authorization code grant needs a code or an authorizationUrl. Fix: paste the captured code, or set authorizationUrl so Rover can listen on localhost.",
    );
  }
  const pkce = createPkce();
  const state = randomBytes(16).toString("hex");
  const timeoutMs = Math.min(request.timeoutMs ?? CALLBACK_TTL_MS, CALLBACK_TTL_MS);
  if (request.redirectUri && !isLocalRedirect(request.redirectUri)) {
    throw new RoverError("X360_OAUTH", "OAuth redirectUri must be a localhost URL. Fix: use http://127.0.0.1:<port>/callback.");
  }
  const requested = request.redirectUri ? new URL(request.redirectUri) : undefined;
  const listenPort = requested?.port ? Number(requested.port) : 0;
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const redirectUri = requested ? request.redirectUri! : `http://127.0.0.1:${port}/callback`;

  const authorize = new URL(request.authorizationUrl);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", request.clientId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", pkce.challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  if (request.scope) authorize.searchParams.set("scope", request.scope);
  const pending = waitForCode(server, state, timeoutMs);
  request.onReady?.({ redirectUri, state, authorizeUrl: authorize.toString() });
  console.error(`Open this URL to authorize X360 Rover:\n${authorize.toString()}`);

  try {
    const code = await pending;
    return { code, state, redirectUri, codeVerifier: pkce.verifier };
  } finally {
    await new Promise<void>((resolve) => {
      server.closeIdleConnections();
      server.closeAllConnections();
      server.close(() => resolve());
    });
  }
}

export function isLocalRedirect(redirectUri: string): boolean {
  try {
    const url = new URL(redirectUri);
    return (url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
  } catch {
    return false;
  }
}

function waitForCode(server: http.Server, expectedState: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new RoverError("X360_OAUTH", "OAuth callback timed out. Fix: start the request again and finish the browser login within two minutes."));
    }, timeoutMs);
    server.on("request", (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const state = url.searchParams.get("state") || "";
      const code = url.searchParams.get("code") || "";
      const error = url.searchParams.get("error");
      res.setHeader("content-type", "text/plain; charset=utf-8");
      if (error || !code || state !== expectedState) {
        res.statusCode = 400;
        res.end("Authorization failed. You can close this window.");
        if (state && state !== expectedState) {
          clearTimeout(timer);
          reject(new RoverError("X360_OAUTH", "OAuth state did not match. Fix: start the login again."));
        }
        return;
      }
      res.end("Authorization complete. You can close this window.");
      clearTimeout(timer);
      resolve(code);
    });
  });
}

import { RoverError } from "../errors.js";

export function explainTlsError(err: unknown): RoverError {
  const message = err instanceof Error ? err.message : String(err);
  const text = message.toLowerCase();
  if (
    text.includes("bad decrypt") ||
    text.includes("mac verify failure") ||
    text.includes("pkcs12") ||
    text.includes("passphrase") ||
    text.includes("bad password")
  ) {
    return new RoverError(
      "X360_TLS",
      "The client certificate passphrase is wrong or missing. Store the passphrase as a secret and try again.",
    );
  }
  if (
    text.includes("key values mismatch") ||
    text.includes("key mismatch") ||
    text.includes("private key does not match") ||
    text.includes("certificate does not match")
  ) {
    return new RoverError(
      "X360_TLS",
      "The client certificate and private key do not match. Choose the certificate and key that were issued together.",
    );
  }
  if (
    text.includes("unable to verify") ||
    text.includes("self signed") ||
    text.includes("self-signed") ||
    text.includes("unable to get local issuer") ||
    text.includes("certificate verify failed") ||
    text.includes("unable_to_verify") ||
    text.includes("depth_zero_self_signed")
  ) {
    return new RoverError(
      "X360_TLS",
      "The server certificate is not trusted. Choose the CA that signed it, or use a certificate the system already trusts.",
    );
  }
  if (text.includes("certificate") || text.includes("ssl") || text.includes("tls") || text.includes("alert")) {
    return new RoverError("X360_TLS", `The TLS handshake failed: ${message}`);
  }
  return err instanceof RoverError ? err : new RoverError("X360_NETWORK", message);
}

export function looksLikeTlsFailure(message: string): boolean {
  const text = message.toLowerCase();
  return (
    text.includes("certificate") ||
    text.includes("ssl") ||
    text.includes("tls") ||
    text.includes("handshake") ||
    text.includes("alert") ||
    text.includes("key values mismatch") ||
    text.includes("bad decrypt")
  );
}

import { createPublicKey, timingSafeEqual, verify } from "node:crypto";

function timingSafeEqualBool(actual: boolean, expected: boolean): boolean {
  const a = Buffer.from([actual ? 1 : 0]);
  const b = Buffer.from([expected ? 1 : 0]);
  return timingSafeEqual(a, b) && actual === expected;
}

/** Production key id. Shipped builds trust only this kid. */
export const DEFAULT_LICENSE_KID = "x360-prod-2027";

/**
 * Production Ed25519 public key, SPKI DER, base64.
 * The matching private key is held by the owner and is not in this repository.
 */
export const LICENSE_PUBLIC_KEY_SPKI_B64 =
  "MCowBQYDK2VwAyEAbmCTtZNe8K80pqbARZv0L28z7zAft3LirPtZY2PAbLc=";

export const LICENSE_ENV = "X360_LICENSE_KEY";

export interface LicensePayload {
  iss: string;
  licensee: string;
  plan: string;
  seats: number;
  iat: number;
  exp: number;
  kid?: string;
}

/** Public keys trusted by shipped builds. */
export const LICENSE_PUBLIC_KEYS: Record<string, string> = {
  "x360-prod-2027": LICENSE_PUBLIC_KEY_SPKI_B64,
};

export interface LicenseCheckResult {
  ok: boolean;
  reason?: string;
  payload?: LicensePayload;
  ci: boolean;
  grace: boolean;
}

const CI_MARKERS = [
  "CI",
  "GITHUB_ACTIONS",
  "GITLAB_CI",
  "TF_BUILD",
  "JENKINS_URL",
  "JENKINS_HOME",
  "BITBUCKET_BUILD_NUMBER",
  "CIRCLECI",
  "TRAVIS",
  "BUILDKITE",
  "CODEBUILD_BUILD_ID",
  "TEAMCITY_VERSION",
  "APPVEYOR",
  "bamboo_buildKey",
  "SYSTEM_TEAMFOUNDATIONCOLLECTIONURI",
  "BUILD_BUILDID",
  "HUDSON_URL",
];

export function isCiEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.X360_FORCE_LOCAL === "1") return false;
  return CI_MARKERS.some((key) => {
    const value = env[key];
    if (value == null || value === "") return false;
    if (key === "CI") return value !== "false" && value !== "0";
    return true;
  });
}

export function decodeLicenseToken(token: string): { payload: LicensePayload; payloadB64: string; signature: Buffer; kid: string } {
  const trimmed = token.trim();
  const parts = trimmed.split(".");
  if (parts[0] !== "x360lic") {
    throw new Error("License key format is invalid. Expected x360lic.v1.<payload>.<signature>");
  }
  let kid = DEFAULT_LICENSE_KID;
  let payloadB64 = "";
  let signatureB64 = "";
  let prefixKid: string | undefined;
  if (parts.length === 4 && parts[1] === "v1") {
    payloadB64 = parts[2];
    signatureB64 = parts[3];
  } else if (parts.length === 5 && parts[1] === "v2") {
    prefixKid = parts[2];
    kid = prefixKid;
    payloadB64 = parts[3];
    signatureB64 = parts[4];
  } else {
    throw new Error("License key format is invalid. Expected x360lic.v1.<payload>.<signature>");
  }
  const payloadJson = Buffer.from(payloadB64, "base64url").toString("utf8");
  const payload = JSON.parse(payloadJson) as LicensePayload;
  const signature = Buffer.from(signatureB64, "base64url");
  if (prefixKid && payload.kid && payload.kid !== prefixKid) {
    throw new Error("License key id does not match the signed payload");
  }
  return { payload, payloadB64, signature, kid: prefixKid || payload.kid || kid };
}

export function verifyLicenseToken(
  token: string,
  publicKeySpkiB64?: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): LicensePayload {
  const { payload, payloadB64, signature, kid } = decodeLicenseToken(token);
  const selected = publicKeySpkiB64 || LICENSE_PUBLIC_KEYS[kid];
  if (!selected) throw new Error(`License key id "${kid}" is not recognized`);
  const key = createPublicKey({
    key: Buffer.from(selected, "base64"),
    format: "der",
    type: "spki",
  });
  const ok = verify(null, Buffer.from(payloadB64, "utf8"), key, signature);
  if (!timingSafeEqualBool(ok, true)) throw new Error("License signature is invalid");
  if (payload.iss !== "X360 AI Tech") throw new Error("License issuer is invalid");
  if (!payload.licensee) throw new Error("License is missing licensee");
  if (typeof payload.exp !== "number" || payload.exp < nowSeconds) {
    throw new Error(`License expired for ${payload.licensee}`);
  }
  return payload;
}

export function checkLicense(options: {
  licenseKey?: string;
  grace?: boolean;
  env?: NodeJS.ProcessEnv;
  publicKeySpkiB64?: string;
}): LicenseCheckResult {
  const env = options.env || process.env;
  const ci = isCiEnvironment(env);
  const grace = Boolean(options.grace || env.X360_LICENSE_GRACE === "1" || env.X360_LICENSE_GRACE === "eval");
  if (!ci) {
    return { ok: true, ci: false, grace: false };
  }
  const token = options.licenseKey || env[LICENSE_ENV];
  if (!token) {
    if (grace) {
      return {
        ok: true,
        ci: true,
        grace: true,
        reason: "CI license grace/eval is enabled. A commercial license is required for production CI/CD use.",
      };
    }
    return {
      ok: false,
      ci: true,
      grace: false,
      reason:
        "X360 Rover detected a CI/CD environment. Commercial use in CI/CD requires a license key.\n" +
        "Set X360_LICENSE_KEY or pass --license <key>. Local runs never need a key.\n" +
        "Evaluation: set X360_LICENSE_GRACE=eval to continue with a warning.\n" +
        "Contact X360 AI Tech: https://x360aitech.com or support@x360aitech.com",
    };
  }
  try {
    const payload = verifyLicenseToken(token, options.publicKeySpkiB64);
    return { ok: true, ci: true, grace: false, payload };
  } catch (err) {
    if (grace) {
      return {
        ok: true,
        ci: true,
        grace: true,
        reason: `License check failed (${err instanceof Error ? err.message : String(err)}). Grace/eval is enabled.`,
      };
    }
    return {
      ok: false,
      ci: true,
      grace: false,
      reason: `Invalid X360 Rover license: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

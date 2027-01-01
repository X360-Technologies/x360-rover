import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  checkLicense,
  DEFAULT_LICENSE_KID,
  isCiEnvironment,
  LICENSE_PUBLIC_KEYS,
  verifyLicenseToken,
} from "../src/license.js";

const OLD_DEV_CI_LIC =
  "x360lic.v1.eyJpc3MiOiJYMzYwIEFJIFRlY2giLCJsaWNlbnNlZSI6IlgzNjAgUm92ZXIgQ0kiLCJwbGFuIjoiY2kiLCJzZWF0cyI6NSwiaWF0IjoxNzk4NzUxODQ3LCJleHAiOjIxMTQxMTE4NDd9.D8LcxEnfKpDyFNLDw1Tum63zXrFOh1DTkoAVbWyVYgcE3wT4rniN7xKoDvEESsP72h-fOTQ1T3DypXWA4FA6BA";

function mint(privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"], payload: object): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = sign(null, Buffer.from(payloadB64, "utf8"), privateKey).toString("base64url");
  return `x360lic.v1.${payloadB64}.${signature}`;
}

describe("CI detection", () => {
  it("detects common CI markers", () => {
    expect(isCiEnvironment({ GITHUB_ACTIONS: "true" })).toBe(true);
    expect(isCiEnvironment({ TF_BUILD: "True" })).toBe(true);
    expect(isCiEnvironment({ GITLAB_CI: "true" })).toBe(true);
    expect(isCiEnvironment({ JENKINS_URL: "http://jenkins" })).toBe(true);
    expect(isCiEnvironment({ BITBUCKET_BUILD_NUMBER: "12" })).toBe(true);
    expect(isCiEnvironment({})).toBe(false);
    expect(isCiEnvironment({ CI: "true", X360_FORCE_LOCAL: "1" })).toBe(false);
  });
});

describe("license verification", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const validPayload = {
    iss: "X360 AI Tech",
    licensee: "Test Org",
    plan: "ci",
    seats: 5,
    iat: Math.floor(Date.now() / 1000) - 10,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };

  it("accepts a valid signed token", () => {
    const token = mint(privateKey, validPayload);
    const payload = verifyLicenseToken(token, spki);
    expect(payload.licensee).toBe("Test Org");
  });

  it("rejects a tampered token", () => {
    const token = mint(privateKey, validPayload) + "x";
    expect(() => verifyLicenseToken(token, spki)).toThrow();
  });

  it("never requires a key for local runs", () => {
    const result = checkLicense({ env: {}, publicKeySpkiB64: spki });
    expect(result.ok).toBe(true);
    expect(result.ci).toBe(false);
  });

  it("requires a key in CI unless grace is enabled", () => {
    const denied = checkLicense({ env: { CI: "true" }, publicKeySpkiB64: spki });
    expect(denied.ok).toBe(false);
    const grace = checkLicense({ env: { CI: "true" }, grace: true, publicKeySpkiB64: spki });
    expect(grace.ok).toBe(true);
    expect(grace.grace).toBe(true);
  });

  it("rejects malformed, expired, and wrong-issuer tokens", () => {
    expect(() => verifyLicenseToken("nope", spki)).toThrow(/format/);
    expect(() => verifyLicenseToken("x360lic.v2.unknown.abc.def", spki)).toThrow();
    const expired = mint(privateKey, { ...validPayload, exp: 1 });
    expect(() => verifyLicenseToken(expired, spki)).toThrow(/expired/);
    const badIss = mint(privateKey, { ...validPayload, iss: "Someone Else" });
    expect(() => verifyLicenseToken(badIss, spki)).toThrow(/issuer/);
    const noName = mint(privateKey, { ...validPayload, licensee: "" });
    expect(() => verifyLicenseToken(noName, spki)).toThrow(/licensee/);
  });

  it("allows grace when a CI license is invalid", () => {
    const result = checkLicense({
      env: { CI: "true" },
      licenseKey: "bad",
      grace: true,
      publicKeySpkiB64: spki,
    });
    expect(result.ok).toBe(true);
    expect(result.grace).toBe(true);
  });

  it("accepts a valid key in CI", () => {
    const token = mint(privateKey, validPayload);
    const result = checkLicense({
      env: { GITHUB_ACTIONS: "true" },
      licenseKey: token,
      publicKeySpkiB64: spki,
    });
    expect(result.ok).toBe(true);
    expect(result.payload?.plan).toBe("ci");
  });

  it("trusts only the production key id in shipped verification", () => {
    expect(DEFAULT_LICENSE_KID).toBe("x360-prod-2027");
    expect(Object.keys(LICENSE_PUBLIC_KEYS)).toEqual(["x360-prod-2027"]);
    expect(LICENSE_PUBLIC_KEYS["x360-prod-2027"]).toBe(
      "MCowBQYDK2VwAyEAbmCTtZNe8K80pqbARZv0L28z7zAft3LirPtZY2PAbLc=",
    );
    expect(() => verifyLicenseToken(OLD_DEV_CI_LIC)).toThrow(/signature|recognized/);
    const token = mint(privateKey, { ...validPayload, kid: "x360-2026" });
    expect(() => verifyLicenseToken(token)).toThrow(/recognized|signature/);
    const payloadB64 = Buffer.from(JSON.stringify({ ...validPayload, kid: DEFAULT_LICENSE_KID }), "utf8").toString("base64url");
    const signature = sign(null, Buffer.from(payloadB64, "utf8"), privateKey).toString("base64url");
    expect(() => verifyLicenseToken(`x360lic.v2.wrong-kid.${payloadB64}.${signature}`, spki)).toThrow(/does not match|recognized/);
  });
});

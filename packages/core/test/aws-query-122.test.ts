import { createHash, createHmac } from "node:crypto";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { applyAuth } from "../src/http/auth.js";

const ctx = { vars: {}, secrets: { values: {}, names: new Set<string>() }, processEnv: {} };

describe("1.2.2 AWS canonical query", () => {
  it("signs a query with spaces and unsorted keys so a SigV4 verifier accepts it", async () => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const header = String(req.headers.authorization || "");
      const signedAt = header.indexOf("SignedHeaders=");
      const signatureAt = header.indexOf(", Signature=");
      const signed = header.slice(signedAt + "SignedHeaders=".length, signatureAt).split(";");
      const canonicalQuery = [...url.searchParams.entries()]
        .map(([key, value]) => [encode(key), encode(value)] as const)
        .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0))
        .map(([key, value]) => `${key}=${value}`)
        .join("&");
      const canonicalHeaders = signed.map((name) => `${name}:${String(req.headers[name] || "").trim()}\n`).join("");
      const payloadHash = createHash("sha256").update("").digest("hex");
      const canonical = ["GET", url.pathname, canonicalQuery, canonicalHeaders, signed.join(";"), payloadHash].join("\n");
      const amzDate = String(req.headers["x-amz-date"] || "");
      const scope = `${amzDate.slice(0, 8)}/us-east-1/s3/aws4_request`;
      const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${createHash("sha256").update(canonical).digest("hex")}`;
      const kDate = createHmac("sha256", "AWS4secret").update(amzDate.slice(0, 8)).digest();
      const kRegion = createHmac("sha256", kDate).update("us-east-1").digest();
      const kService = createHmac("sha256", kRegion).update("s3").digest();
      const kSigning = createHmac("sha256", kService).update("aws4_request").digest();
      const expected = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
      const actual = header.slice(signatureAt + ", Signature=".length);
      res.statusCode = expected === actual && !url.search.includes("+") ? 200 : 403;
      res.end(expected === actual ? "ok" : "denied");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const port = (server.address() as { port: number }).port;
    const url = new URL(`http://127.0.0.1:${port}/bucket?prefix=hello world&list-type=2`);
    const headers: Record<string, string> = {};
    try {
      await applyAuth(
        { type: "aws", aws: { accessKeyId: "AKID", secretAccessKey: "secret", region: "us-east-1", service: "s3" } },
        headers,
        url,
        ctx,
        { method: "GET", body: "" },
      );
      const response = await fetch(url, { headers });
      expect(response.status).toBe(200);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});

function encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

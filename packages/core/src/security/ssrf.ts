import dns from "node:dns/promises";
import net from "node:net";
import { RoverError } from "../errors.js";

const BLOCKED_HOSTS = new Set(["metadata.google.internal", "metadata", "localhost"]);

export function assertHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RoverError("X360_SSRF", `SSRF guard rejected an invalid URL: ${rawUrl}. Fix: use an http or https URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new RoverError("X360_SSRF", "SSRF guard: only http and https URLs can be requested. Fix: do not follow file, data, or other schemes.");
  }
  return parsed;
}

export async function assertPublicUrl(rawUrl: string, allowPrivate = false): Promise<void> {
  const parsed = assertHttpUrl(rawUrl);
  if (allowPrivate) return;
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new RoverError("X360_SSRF", `SSRF guard blocked host ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host) && !isLoopback(host)) {
      throw new RoverError("X360_SSRF", `SSRF guard blocked private address ${host}`);
    }
    return;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    return;
  }
  for (const record of records) {
    if (isPrivateAddress(record.address) && !isLoopback(record.address)) {
      throw new RoverError("X360_SSRF", `SSRF guard blocked ${host} because it resolves to ${record.address}`);
    }
  }
}

export function isLoopback(address: string): boolean {
  const ip = address.toLowerCase();
  return ip === "::1" || ip.startsWith("127.") || ip.startsWith("::ffff:127.");
}

export function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase();
  if (ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("127.") || ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:")) return true;
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (ip.startsWith("::ffff:")) return isPrivateAddress(ip.slice(7));
  return false;
}

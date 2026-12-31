import fs from "node:fs";
import path from "node:path";
import { findCollections, loadCollection } from "@x360ai/rover-core";
import { checkLicense } from "./license.js";

export async function runDoctor(collection?: string): Promise<number> {
  const checks: Array<{ name: string; ok: boolean; detail: string; fix?: string }> = [];
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js",
    ok: major >= 20,
    detail: `Node ${process.versions.node}`,
    fix: "Install Node.js 20 or newer.",
  });

  const license = checkLicense({});
  checks.push({
    name: "License",
    ok: license.ok,
    detail: license.ci ? (license.ok ? "CI license accepted or grace enabled" : license.reason || "CI license missing") : "Local run, no license required",
    fix: "Set X360_LICENSE_KEY for CI, or X360_LICENSE_GRACE=eval for evaluation.",
  });

  const roots = collection ? [path.resolve(collection)] : findCollections(process.cwd());
  if (!roots.length) {
    checks.push({
      name: "Collections",
      ok: false,
      detail: "No x360.collection.yaml found",
      fix: "Run x360-rover init to create a collection.",
    });
  }
  for (const root of roots) {
    try {
      const loaded = loadCollection(root);
      checks.push({
        name: `Collection ${loaded.collection.name}`,
        ok: loaded.requests.length > 0,
        detail: `${loaded.requests.length} requests, environments: ${loaded.environments.map((e) => e.name).join(", ") || "none"}`,
        fix: "Add a request with x360-rover or the New Request command.",
      });
      const envExample = path.join(root, ".env");
      checks.push({
        name: "Secrets file",
        ok: true,
        detail: fs.existsSync(envExample) ? ".env is present and should stay gitignored" : "No .env file. Secrets can come from the process environment.",
      });
    } catch (err) {
      checks.push({
        name: `Collection ${root}`,
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
        fix: "Fix the YAML error named above, then run doctor again.",
      });
    }
  }

  const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy;
  checks.push({
    name: "Proxy",
    ok: true,
    detail: proxy ? `Proxy configured: ${proxy.replace(/\/\/.*@/, "//***@")}` : "No HTTP proxy environment variable",
  });
  checks.push({
    name: "Custom CA",
    ok: !process.env.NODE_EXTRA_CA_CERTS || fs.existsSync(process.env.NODE_EXTRA_CA_CERTS),
    detail: process.env.NODE_EXTRA_CA_CERTS ? `NODE_EXTRA_CA_CERTS=${process.env.NODE_EXTRA_CA_CERTS}` : "Using the system trust store",
    fix: "Point NODE_EXTRA_CA_CERTS or --cacert at a readable CA file.",
  });

  try {
    const res = await fetch("https://example.com", { method: "HEAD", signal: AbortSignal.timeout(8000) });
    checks.push({ name: "Network", ok: res.ok || res.status < 500, detail: `example.com responded ${res.status}` });
  } catch (err) {
    checks.push({
      name: "Network",
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      fix: "Check DNS, proxy, and firewall settings.",
    });
  }

  let failed = 0;
  for (const check of checks) {
    console.log(`${check.ok ? "PASS" : "FAIL"}  ${check.name}: ${check.detail}`);
    if (!check.ok) {
      failed += 1;
      if (check.fix) console.log(`      Fix: ${check.fix}`);
    }
  }
  console.log(failed ? `\n${failed} check(s) need attention. See docs/TROUBLESHOOTING.md.` : "\nAll checks passed.");
  return failed ? 1 : 0;
}

import fs from "node:fs";
import path from "node:path";
import type { RunSummary } from "../types.js";
import { COMPANY_NAME, COMPANY_URL, PRODUCT_NAME } from "../brand.js";
import { redactText } from "../security/redact.js";

export function renderConsole(summary: RunSummary): string {
  const lines: string[] = [];
  lines.push(`${PRODUCT_NAME} — ${summary.collection}`);
  if (summary.environment) lines.push(`Environment: ${summary.environment}`);
  lines.push("");
  for (const result of summary.results) {
    const mark = result.passed ? "PASS" : "FAIL";
    const status = result.status != null ? String(result.status) : "ERR";
    const grpc = result.response?.grpc ? `  gRPC ${result.response.grpc.status} (${result.response.grpc.code})` : "";
    lines.push(
      `${mark}  ${result.method.padEnd(6)} ${status.padEnd(4)} ${result.timeMs}ms  ${result.name}${grpc}${result.pollAttempts ? `  attempts ${result.pollAttempts}` : ""}`,
    );
    if (result.response?.grpc?.message && result.response.grpc.code !== 0) {
      lines.push(`      ${result.response.grpc.message}`);
    }
    if (result.error) lines.push(`      ${result.error}`);
    for (const assertion of result.assertions) {
      const aMark = assertion.passed ? "  ✓" : "  ✗";
      lines.push(`${aMark} ${assertion.name}${assertion.error ? ` — ${assertion.error}` : ""}`);
    }
    for (const log of result.logs) lines.push(`      log: ${log}`);
  }
  lines.push("");
  lines.push(
    `${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped, ${summary.total} total (${summary.durationMs}ms)`,
  );
  return redactText(lines.join("\n"));
}

export function renderJson(summary: RunSummary): string {
  return redactText(JSON.stringify(summary, null, 2));
}

export function renderJUnit(summary: RunSummary): string {
  const cases = summary.results
    .map((result) => {
      const time = (result.timeMs / 1000).toFixed(3);
      const classname = escapeXml(summary.collection);
      const grpc = result.response?.grpc ? ` [gRPC ${result.response.grpc.status} (${result.response.grpc.code})]` : "";
      const name = escapeXml(`${result.name}${grpc}`);
      if (result.passed) {
        return `    <testcase classname="${classname}" name="${name}" time="${time}" />`;
      }
      const message = escapeXml(result.error || "failed");
      const detail = escapeXml(
        [
          result.error,
          result.response?.grpc
            ? `gRPC ${result.response.grpc.status} (${result.response.grpc.code}): ${result.response.grpc.message}`
            : "",
          result.response?.grpc ? `trailers: ${JSON.stringify(result.response.grpc.trailers)}` : "",
          ...result.assertions.filter((a) => !a.passed).map((a) => `${a.name}: ${a.error}`),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      return `    <testcase classname="${classname}" name="${name}" time="${time}">\n      <failure message="${message}">${detail}</failure>\n    </testcase>`;
    })
    .join("\n");
  const time = (summary.durationMs / 1000).toFixed(3);
  return redactText(`<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="${summary.total}" failures="${summary.failed}" skipped="${summary.skipped}" time="${time}">
  <testsuite name="${escapeXml(summary.collection)}" tests="${summary.total}" failures="${summary.failed}" skipped="${summary.skipped}" time="${time}">
${cases}
  </testsuite>
</testsuites>
`);
}

export function renderHtml(summary: RunSummary): string {
  const rows = summary.results
    .map((result) => {
      const cls = result.passed ? "pass" : "fail";
      const assertions = result.assertions
        .map(
          (a) =>
            `<li class="${a.passed ? "pass" : "fail"}">${escapeHtml(a.name)}${a.error ? ` — ${escapeHtml(a.error)}` : ""}</li>`,
        )
        .join("");
      return `<tr class="${cls}">
        <td>${result.passed ? "PASS" : "FAIL"}</td>
        <td>${escapeHtml(result.method)}</td>
        <td>${result.status ?? ""}</td>
        <td>${result.timeMs} ms</td>
        <td>${escapeHtml(result.name)}<div class="path">${escapeHtml(result.relativePath)}</div>
        ${assertions ? `<ul>${assertions}</ul>` : ""}
        ${result.error ? `<div class="error">${escapeHtml(result.error)}</div>` : ""}</td>
      </tr>`;
    })
    .join("\n");

  return redactText(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(PRODUCT_NAME)} — ${escapeHtml(summary.collection)}</title>
  <style>
    :root { color-scheme: dark; }
    body { font-family: "Segoe UI", system-ui, sans-serif; background: #0b1220; color: #e8eefc; margin: 0; }
    header { padding: 24px 32px; background: linear-gradient(135deg, #0f2744, #123a5c); border-bottom: 1px solid #1e4d73; }
    h1 { margin: 0 0 8px; font-size: 22px; }
    .meta { color: #9fb4d0; }
    .stats { display: flex; gap: 16px; padding: 16px 32px; }
    .stat { background: #122033; border: 1px solid #1e3a5f; border-radius: 10px; padding: 12px 16px; min-width: 90px; }
    .stat b { display: block; font-size: 20px; }
    table { width: calc(100% - 64px); margin: 0 32px 32px; border-collapse: collapse; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #1e3a5f; vertical-align: top; }
    tr.pass td:first-child { color: #3dd68c; font-weight: 700; }
    tr.fail td:first-child { color: #ff6b7a; font-weight: 700; }
    .path { color: #8aa0bd; font-size: 12px; }
    .error { color: #ff6b7a; margin-top: 6px; }
    ul { margin: 8px 0 0; padding-left: 18px; }
    li.fail { color: #ff6b7a; }
    footer { padding: 16px 32px 32px; color: #8aa0bd; font-size: 12px; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeHtml(PRODUCT_NAME)}</h1>
    <div class="meta">${escapeHtml(summary.collection)}${summary.environment ? ` · ${escapeHtml(summary.environment)}` : ""} · ${escapeHtml(summary.startedAt)}</div>
  </header>
  <section class="stats">
    <div class="stat"><b>${summary.total}</b>Total</div>
    <div class="stat"><b>${summary.passed}</b>Passed</div>
    <div class="stat"><b>${summary.failed}</b>Failed</div>
    <div class="stat"><b>${summary.durationMs} ms</b>Duration</div>
  </section>
  <table>
    <thead><tr><th>Result</th><th>Method</th><th>Status</th><th>Time</th><th>Request</th></tr></thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <footer>Generated by ${escapeHtml(PRODUCT_NAME)} · ${escapeHtml(COMPANY_NAME)} · ${escapeHtml(COMPANY_URL)}</footer>
</body>
</html>
`);
}

export function writeReports(
  summary: RunSummary,
  reporters: string[],
  outDir: string,
): { consoleText?: string; files: string[] } {
  fs.mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  let consoleText: string | undefined;
  for (const name of reporters) {
    if (name === "console") {
      consoleText = renderConsole(summary);
    } else if (name === "json") {
      const file = path.join(outDir, "x360-report.json");
      fs.writeFileSync(file, renderJson(summary), "utf8");
      files.push(file);
    } else if (name === "junit") {
      const file = path.join(outDir, "x360-junit.xml");
      fs.writeFileSync(file, renderJUnit(summary), "utf8");
      files.push(file);
    } else if (name === "html") {
      const file = path.join(outDir, "x360-report.html");
      fs.writeFileSync(file, renderHtml(summary), "utf8");
      files.push(file);
    } else {
      throw new Error(`Unknown reporter: ${name}`);
    }
  }
  return { consoleText, files };
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function escapeHtml(value: string): string {
  return escapeXml(value);
}

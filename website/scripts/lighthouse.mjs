import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";
import { BASE } from "../src/site.mjs";

const dist = path.resolve(import.meta.dirname, "../static");
const port = 43291;
const pages = ["/", "/getting-started/", "/cli/", "/faq/", "/compare/bruno/"];
const thresholds = { seo: 95, accessibility: 95, performance: 90 };

const serveRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rover-docs-"));
fs.cpSync(dist, path.join(serveRoot, "rover"), { recursive: true });

const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
  cwd: serveRoot,
  stdio: "ignore",
});

await new Promise((resolve) => setTimeout(resolve, 800));

const chrome = await chromeLauncher.launch({
  chromeFlags: ["--headless", "--no-sandbox", "--disable-gpu"],
});

let failed = false;
const report = [];

try {
  for (const page of pages) {
    const url = `http://127.0.0.1:${port}${BASE}${page}`;
    const result = await lighthouse(url, {
      port: chrome.port,
      output: "json",
      onlyCategories: ["performance", "accessibility", "seo"],
    });
    const scores = {
      page: `${BASE}${page}`,
      performance: Math.round((result.lhr.categories.performance.score || 0) * 100),
      accessibility: Math.round((result.lhr.categories.accessibility.score || 0) * 100),
      seo: Math.round((result.lhr.categories.seo.score || 0) * 100),
    };
    report.push(scores);
    console.log(
      `${scores.page}  perf ${scores.performance}  a11y ${scores.accessibility}  seo ${scores.seo}`,
    );
    if (
      scores.performance < thresholds.performance ||
      scores.accessibility < thresholds.accessibility ||
      scores.seo < thresholds.seo
    ) {
      failed = true;
    }
  }
} finally {
  await chrome.kill();
  server.kill();
  fs.rmSync(serveRoot, { recursive: true, force: true });
}

fs.writeFileSync(
  path.resolve(import.meta.dirname, "../lighthouse-report.json"),
  JSON.stringify(report, null, 2),
);

if (failed) {
  console.error("Lighthouse scores missed the required thresholds", thresholds);
  process.exit(1);
}

import fs from "node:fs";
import path from "node:path";
import { BASE } from "../src/site.mjs";

const dist = path.resolve(import.meta.dirname, "../static");
const htmlFiles = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".html")) htmlFiles.push(full);
  }
}

walk(dist);

const missing = [];
const hrefs = new Set();

for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  for (const match of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    hrefs.add(match[1]);
  }
}

function existsUrl(urlPath) {
  const clean = urlPath.split("#")[0].split("?")[0];
  if (!clean.startsWith(BASE)) return false;
  const rel = clean.slice(BASE.length).replace(/^\//, "");
  if (!rel) return fs.existsSync(path.join(dist, "index.html"));
  const candidates = [
    path.join(dist, rel),
    path.join(dist, rel, "index.html"),
    path.join(dist, `${rel}.html`),
  ];
  return candidates.some((candidate) => fs.existsSync(candidate));
}

for (const href of hrefs) {
  if (/^(https?:|mailto:|tel:|data:)/.test(href)) continue;
  if (href.startsWith("//")) continue;
  if (href.startsWith("#")) continue;
  if (href === `${BASE}/404.md`) continue;
  if (!href.startsWith("/")) continue;
  if (!existsUrl(href)) missing.push(href);
}

if (missing.length) {
  console.error("Broken internal links:");
  for (const href of [...new Set(missing)].sort()) console.error(" -", href);
  process.exit(1);
}

console.log(`Checked ${htmlFiles.length} HTML files, ${hrefs.size} links, no broken internal links`);

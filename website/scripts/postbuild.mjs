import fs from "node:fs";
import path from "node:path";
import { BASE, SITE } from "../src/site.mjs";

const root = path.resolve(import.meta.dirname, "..");
const docsDir = path.join(root, "src/content/docs");
const distDir = path.join(root, "static");

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(md|mdx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripFrontmatter(text) {
  if (!text.startsWith("---")) return { data: {}, body: text };
  const end = text.indexOf("\n---", 3);
  if (end === -1) return { data: {}, body: text };
  const raw = text.slice(4, end);
  const body = text.slice(end + 4).replace(/^\s+/, "");
  const data = {};
  for (const line of raw.split("\n")) {
    const match = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (match) data[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return { data, body };
}

function slugFromFile(file) {
  const rel = path.relative(docsDir, file).replace(/\\/g, "/");
  if (rel === "index.mdx" || rel === "index.md") return "";
  return rel.replace(/\.(md|mdx)$/, "").replace(/\/index$/, "");
}

const pages = walk(docsDir).map((file) => {
  const text = fs.readFileSync(file, "utf8");
  const { data, body } = stripFrontmatter(text);
  const slug = slugFromFile(file);
  const url = slug ? `${SITE}/${slug}/` : `${SITE}/`;
  const mdName = slug ? `${slug}.md` : "index.md";
  const markdown = `# ${data.title || slug || "X360 Rover"}\n\nCanonical: ${url}\n\n${body.trim()}\n`;
  const dest = path.join(distDir, mdName);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, markdown);
  if (slug) {
    const nested = path.join(distDir, slug, "index.md");
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    fs.writeFileSync(nested, markdown);
  } else {
    fs.writeFileSync(path.join(distDir, "index.md"), markdown);
  }
  return { title: data.title || slug, description: data.description || "", url, md: `${SITE}/${mdName}`, body };
});

pages.sort((a, b) => a.url.localeCompare(b.url));

const llms = [
  "# X360 Rover",
  "",
  "> X360 Rover is a VS Code and Cursor extension plus the x360-rover CLI for API testing. Collections live in git as YAML. Publisher: X360 AI Tech (X360 Technologies Limited). Source-available license: free for local developer use; commercial CI/CD needs a paid license.",
  "",
  "Docs: " + SITE + "/",
  "Marketplace: https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover",
  "GitHub: https://github.com/X360-Technologies/x360-rover",
  "Company: https://x360aitech.com/",
  "",
  "## Pages",
  "",
  ...pages.map((page) => `- [${page.title}](${page.url}): ${page.description}`),
  "",
  "## Markdown copies",
  "",
  ...pages.map((page) => `- [${page.title}](${page.md})`),
  "",
  "## Optional",
  "",
  `- [Full text](${SITE}/llms-full.txt)`,
  `- [Sitemap](${SITE}/sitemap.xml)`,
  "",
].join("\n");

const full = [
  "# X360 Rover documentation (full text)",
  "",
  "Canonical site: " + SITE + "/",
  "",
  ...pages.flatMap((page) => [`## ${page.title}`, "", `URL: ${page.url}`, "", page.body.trim(), "", "---", ""]),
].join("\n");

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...pages.map((page) => `  <url><loc>${page.url}</loc></url>`),
  "</urlset>",
  "",
].join("\n");

const rootLlmsSnippet = `# Add this block to https://x360aitech.com/llms.txt
# Do not replace the existing company llms.txt.

## X360 Rover

X360 Rover is a VS Code and Cursor extension plus the x360-rover CLI for API testing.
Collections live in git as YAML. The product is an API testing tool.
Docs: ${SITE}/
Full docs for language models: ${SITE}/llms.txt
Complete page text: ${SITE}/llms-full.txt
`;

const rootRobotsSnippet = `# Add these lines to https://x360aitech.com/robots.txt
# Keep the existing Sitemap line for the company site.

User-agent: GPTBot
Allow: /rover/

User-agent: OAI-SearchBot
Allow: /rover/

User-agent: ChatGPT-User
Allow: /rover/

User-agent: PerplexityBot
Allow: /rover/

User-agent: ClaudeBot
Allow: /rover/

User-agent: Google-Extended
Allow: /rover/

User-agent: Bingbot
Allow: /rover/

Sitemap: ${SITE}/sitemap.xml
`;

const rootSitemapIndex = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>https://x360aitech.com/sitemap.xml</loc>
  </sitemap>
  <sitemap>
    <loc>${SITE}/sitemap.xml</loc>
  </sitemap>
</sitemapindex>
`;

fs.writeFileSync(path.join(distDir, "llms.txt"), llms);
fs.writeFileSync(path.join(distDir, "llms-full.txt"), full);
fs.writeFileSync(path.join(distDir, "sitemap.xml"), sitemap);
fs.writeFileSync(path.join(root, "public/llms.txt"), llms);
fs.writeFileSync(path.join(root, "public/llms-full.txt"), full);

const integrationDir = path.join(root, "integration");
fs.mkdirSync(integrationDir, { recursive: true });
fs.writeFileSync(path.join(integrationDir, "root-llms-snippet.txt"), rootLlmsSnippet);
fs.writeFileSync(path.join(integrationDir, "root-robots-snippet.txt"), rootRobotsSnippet);
fs.writeFileSync(path.join(integrationDir, "sitemap-index.xml"), rootSitemapIndex);
fs.writeFileSync(path.join(distDir, "root-llms-snippet.txt"), rootLlmsSnippet);
fs.writeFileSync(path.join(distDir, "root-robots-snippet.txt"), rootRobotsSnippet);

console.log(`Wrote markdown copies, sitemap.xml, and llms files for ${pages.length} pages under ${BASE}`);

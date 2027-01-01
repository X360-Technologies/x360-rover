import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const media = path.join(root, "media");
const outDir = path.join(media, "screenshots");
const work = fs.mkdtempSync("/tmp/x360-shots-");

const themes = {
  dark: {
    scheme: "dark",
    editor: "#1e1e1e",
    fg: "#cccccc",
    side: "#252526",
    activity: "#333333",
    border: "#2b2b2b",
    input: "#3c3c3c",
    inputFg: "#cccccc",
    button: "#0e639c",
    buttonFg: "#ffffff",
    secondary: "#3a3d41",
    secondaryFg: "#cccccc",
    focus: "#007fd4",
    muted: "#9d9d9d",
    error: "#f48771",
    link: "#3794ff",
    lens: "#3794ff",
    line: "#858585",
    selection: "#264f78",
    problems: "#1e1e1e",
  },
  light: {
    scheme: "light",
    editor: "#ffffff",
    fg: "#333333",
    side: "#f3f3f3",
    activity: "#2c2c2c",
    border: "#e5e5e5",
    input: "#ffffff",
    inputFg: "#333333",
    button: "#007acc",
    buttonFg: "#ffffff",
    secondary: "#e8e8e8",
    secondaryFg: "#333333",
    focus: "#0090f1",
    muted: "#6f6f6f",
    error: "#a1260d",
    link: "#006ab1",
    lens: "#0000ff",
    line: "#237893",
    selection: "#add6ff",
    problems: "#ffffff",
  },
  hc: {
    scheme: "dark",
    editor: "#000000",
    fg: "#ffffff",
    side: "#000000",
    activity: "#000000",
    border: "#6fc3df",
    input: "#000000",
    inputFg: "#ffffff",
    button: "#000000",
    buttonFg: "#ffffff",
    secondary: "#000000",
    secondaryFg: "#ffffff",
    focus: "#f38518",
    muted: "#ffffff",
    error: "#f48771",
    link: "#3794ff",
    lens: "#ffff00",
    line: "#ffffff",
    selection: "#f38518",
    problems: "#000000",
  },
};

function vars(theme) {
  return `:root {
    color-scheme: ${theme.scheme};
    --vscode-font-family: "Segoe UI", sans-serif;
    --vscode-font-size: 13px;
    --vscode-editor-font-family: "DejaVu Sans Mono", monospace;
    --vscode-editor-font-size: 13px;
    --vscode-editor-background: ${theme.editor};
    --vscode-foreground: ${theme.fg};
    --vscode-sideBar-background: ${theme.side};
    --vscode-panel-border: ${theme.border};
    --vscode-input-background: ${theme.input};
    --vscode-input-foreground: ${theme.inputFg};
    --vscode-input-border: ${theme.border};
    --vscode-button-background: ${theme.button};
    --vscode-button-foreground: ${theme.buttonFg};
    --vscode-button-secondaryBackground: ${theme.secondary};
    --vscode-button-secondaryForeground: ${theme.secondaryFg};
    --vscode-focusBorder: ${theme.focus};
    --vscode-descriptionForeground: ${theme.muted};
    --vscode-errorForeground: ${theme.error};
    --vscode-textLink-foreground: ${theme.link};
    --vscode-contrastBorder: ${theme.scheme === "dark" && theme.border === "#6fc3df" ? theme.border : "transparent"};
  }`;
}

function chrome(htmlPath, pngPath) {
  const result = spawnSync("/opt/google/chrome/chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--remote-debugging-port=0",
    `--user-data-dir=${work}/chrome-${path.basename(pngPath)}`,
    "--window-size=1280,800",
    "--virtual-time-budget=2500",
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], { encoding: "utf8", timeout: 12000, killSignal: "SIGKILL" });
  if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size < 1000) {
    throw new Error(result.stderr || `chrome failed for ${pngPath}`);
  }
}

function workbench(theme, sidebar, main) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>
    ${vars(theme)}
    * { box-sizing: border-box; }
    body { margin: 0; height: 100vh; display: flex; flex-direction: column; background: ${theme.editor}; color: ${theme.fg}; font-family: var(--vscode-font-family); font-size: 13px; }
    .title { height: 30px; display: flex; align-items: center; padding: 0 12px; background: ${theme.side}; border-bottom: 1px solid ${theme.border}; }
    .body { flex: 1; display: flex; min-height: 0; }
    .activity { width: 48px; background: ${theme.activity}; color: #fff; display: flex; flex-direction: column; align-items: center; padding-top: 12px; gap: 14px; }
    .activity span { width: 24px; height: 24px; border: 1px solid #fff; border-radius: 4px; }
    .side { width: 260px; background: ${theme.side}; border-right: 1px solid ${theme.border}; padding: 8px 0; overflow: auto; }
    .side h2 { margin: 0; padding: 4px 16px 8px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: ${theme.muted}; }
    .row { padding: 3px 16px; display: flex; justify-content: space-between; gap: 8px; }
    .row.active { background: ${theme.selection}; color: ${theme.scheme === "light" ? "#000" : theme.fg}; }
    .main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .tabs { height: 35px; display: flex; align-items: stretch; background: ${theme.side}; border-bottom: 1px solid ${theme.border}; }
    .tab { padding: 8px 14px; border-right: 1px solid ${theme.border}; background: ${theme.editor}; }
    iframe { border: 0; width: 100%; flex: 1; background: ${theme.editor}; }
    .problems { height: 180px; border-top: 1px solid ${theme.border}; background: ${theme.problems}; }
    .problems h2 { margin: 0; padding: 6px 12px; font-size: 11px; text-transform: uppercase; color: ${theme.muted}; }
    .problem { padding: 4px 12px; color: ${theme.error}; }
    .action { margin: 6px 12px; display: inline-block; background: ${theme.button}; color: ${theme.buttonFg}; padding: 3px 8px; }
    pre.editor { margin: 0; padding: 8px 0; font-family: var(--vscode-editor-font-family); font-size: 13px; line-height: 20px; overflow: auto; flex: 1; }
    .ln { display: inline-block; width: 42px; color: ${theme.line}; text-align: right; padding-right: 12px; }
    .lens { color: ${theme.lens}; padding-left: 54px; }
    .squiggle { text-decoration: underline wavy ${theme.error}; }
    .c { color: #6a9955; } .k { color: #569cd6; } .s { color: #ce9178; } .v { color: #9cdcfe; }
  </style></head><body>
    <div class="title">X360 Rover</div>
    <div class="body">
      <div class="activity"><span></span><span></span></div>
      <aside class="side">${sidebar}</aside>
      <section class="main">${main}</section>
    </div>
  </body></html>`;
}

function editorFrame(themeName) {
  const theme = themes[themeName];
  const css = fs.readFileSync(path.join(media, "editor.css"), "utf8").replaceAll("body {", ".webview {").replace("height: 100vh;", "height: 100%;");
  const js = fs.readFileSync(path.join(media, "editor.js"), "utf8");
  const inner = `<style>${css}</style><script>window.acquireVsCodeApi = () => ({ postMessage() {} });</script>
    <header class="top">
      <label class="sr" for="protocol">Protocol</label>
      <select id="protocol" aria-label="Protocol"><option value="http">HTTP</option></select>
      <label class="sr" for="method">Method</label>
      <select id="method" aria-label="HTTP method"></select>
      <label class="sr" for="url">URL</label>
      <input id="url" placeholder="{{baseUrl}}/path" aria-label="Request URL" />
      <button id="save">Save</button>
      <button id="send" class="primary">Send</button>
    </header>
    <div id="varWarn" class="warn" role="status"></div>
    <nav class="tabs" id="tabs" role="tablist" aria-label="Request sections">
      <button data-tab="params" class="active" role="tab">Params</button>
      <button data-tab="headers" role="tab">Headers</button>
      <button data-tab="body" role="tab">Body</button>
      <button data-tab="auth" role="tab">Auth</button>
      <button data-tab="scripts" role="tab">Scripts</button>
      <button data-tab="tests" role="tab">Tests</button>
      <button data-tab="extract" role="tab">Extract</button>
    </nav>
    <section id="panel" role="tabpanel"></section>
    <section class="response">
      <div class="response-head"><strong id="responseTitle">Response</strong><span id="status" class="muted">Ready</span></div>
      <div class="toolbar">
        <label class="sr" for="search">Search response</label>
        <input id="search" placeholder="Search response" />
        <button id="copyBody">Copy</button>
        <button id="copyCurl">Copy as curl</button>
        <button id="copyDebug">Copy debug report</button>
        <button id="ask">Ask Copilot</button>
      </div>
      <ol id="messageLog" class="log" hidden></ol>
      <pre id="responseBody">Send a request to see the response.</pre>
      <details><summary>Timeline</summary><pre id="timeline"></pre></details>
    </section>
    <script>
      window.acquireVsCodeApi = () => ({ postMessage() {} });
    </script>
    <script>${js}</script>
    <script>
      setTimeout(() => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "load",
          data: {
            name: "Create pet",
            request: {
              method: "POST",
              url: "{{baseUrl}}/pet",
              auth: { type: "oauth2", oauth2: { grantType: "client_credentials", accessTokenUrl: "https://login.example/oauth/token", clientId: "{{clientId}}", clientSecret: "{{clientSecret}}", scope: "pets.write" } },
              tls: { pfxFile: "client.pfx" }
            }
          }
        }}));
        document.querySelector('[data-tab="auth"]').click();
        const token = document.getElementById("tokenStatus");
        if (token) {
          token.textContent = "Token ready. It stays in memory and is not shown here.";
          token.className = "ok";
        }
      }, 0);
    </script>`;
  const page = workbench(theme, `<h2>Collections</h2><div class="row">jsonplaceholder</div><div class="row active">Create pet</div><div class="row">List pets</div>`,
    `<div class="tabs"><div class="tab">Create pet</div></div><div class="webview">${inner}</div>`);
  return page.replace("</style></head>", `.webview { flex: 1; min-height: 0; overflow: auto; } .webview .response { max-height: 120px; min-height: 80px; } .webview #panel { min-height: 280px; }</style></head>`);
}

function httpFrame(theme) {
  const lines = [
    ["1", `<span class="c"># Login, then call the API</span>`],
    ["2", `<span class="v">@host</span> = https://api.example`],
    ["3", `<span class="c">### Login</span>`],
    ["4", `<span class="lens">Send Request</span>`],
    ["5", `<span class="k">POST</span> {{host}}/login`],
    ["6", `Content-Type: application/json`],
    ["7", ``],
    ["8", `{ "user": "{{user}}" }`],
  ];
  const body = lines.map(([n, text]) => `<div><span class="ln">${n}</span>${text}</div>`).join("");
  return workbench(theme, `<h2>Collections</h2><div class="row active">sample.http</div>`,
    `<div class="tabs"><div class="tab">sample.http</div></div><pre class="editor">${body}</pre>`);
}

function mocksFrame(theme) {
  const log = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    ${vars(theme)}
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 12px; }
    table { width: 100%; border-collapse: collapse; }
    td, th { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
  </style></head><body>
    <h1>Mock request log</h1>
    <p>http://127.0.0.1:4010 · bound to 127.0.0.1</p>
    <table><thead><tr><th>Method</th><th>Path</th><th>Status</th></tr></thead>
    <tbody><tr><td>GET</td><td>/pet/findByStatus</td><td>200</td></tr><tr><td>POST</td><td>/pet</td><td>200</td></tr></tbody></table>
  </body></html>`;
  void log;
  return workbench(theme, `<h2>Mocks</h2><div class="row active"><span>openapi.json</span><span>Running on 4010</span></div><div class="row"><span>Start</span><span>Stop</span></div>`,
    `<div class="tabs"><div class="tab">Mock request log</div></div>
     <div style="padding:12px">
       <h1 style="font-size:18px;margin:0 0 8px">Mock request log</h1>
       <p>http://127.0.0.1:4010 · bound to 127.0.0.1</p>
       <table style="width:100%;border-collapse:collapse">
         <thead><tr><th style="text-align:left;padding:6px 8px;border-bottom:1px solid ${theme.border}">Method</th><th style="text-align:left;padding:6px 8px;border-bottom:1px solid ${theme.border}">Path</th><th style="text-align:left;padding:6px 8px;border-bottom:1px solid ${theme.border}">Status</th></tr></thead>
         <tbody>
           <tr><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">GET</td><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">/pet/findByStatus</td><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">200</td></tr>
           <tr><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">POST</td><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">/pet</td><td style="padding:6px 8px;border-bottom:1px solid ${theme.border}">200</td></tr>
         </tbody>
       </table>
     </div>`);
}

function contractFrame(theme) {
  const yaml = [
    ["1", "kind: request"],
    ["2", "name: Missing pet"],
    ["3", "request:"],
    ["4", "  method: GET"],
    ["5", `  url: <span class="squiggle">{{baseUrl}}/pet/999</span>`],
  ].map(([n, text]) => `<div><span class="ln">${n}</span>${text}</div>`).join("");
  return workbench(theme, `<h2>Collections</h2><div class="row active">Missing pet</div>`,
    `<div class="tabs"><div class="tab">missing-pet.x360.yaml</div></div><pre class="editor">${yaml}</pre>
     <div class="problems"><h2>Problems</h2>
       <div class="problem">contract: Response status 404 is not documented</div>
       <div class="problem">contract: Missing required field id</div>
       <div class="action">Ask Copilot to fix</div>
     </div>`);
}

const pages = {
  auth: editorFrame,
  http: (name) => httpFrame(themes[name]),
  mocks: (name) => mocksFrame(themes[name]),
  contract: (name) => contractFrame(themes[name]),
};

for (const kind of Object.keys(pages)) {
  for (const themeName of Object.keys(themes)) {
    const htmlPath = path.join(work, `${kind}-${themeName}.html`);
    fs.writeFileSync(htmlPath, pages[kind](themeName));
    const suffix = themeName === "hc" ? "hc" : themeName;
    chrome(htmlPath, path.join(outDir, `${kind}-${suffix}.png`));
  }
}

console.log(`Wrote screenshots to ${outDir}`);

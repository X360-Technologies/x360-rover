import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  loadCollection,
  readYamlFile,
  runCollection,
  saveRequest,
  type RequestFile,
  type RequestRunResult,
} from "@x360ai/rover-core";

const panels = new Map<string, vscode.WebviewPanel>();

export function openRequestEditor(
  context: vscode.ExtensionContext,
  filePath: string,
  getEnvName: () => string | undefined,
): void {
  const existing = panels.get(filePath);
  if (existing) {
    existing.reveal(vscode.ViewColumn.One);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    "x360.request",
    path.basename(filePath),
    vscode.ViewColumn.One,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media"))],
    },
  );
  panels.set(filePath, panel);
  panel.onDidDispose(() => panels.delete(filePath));

  const media = (file: string) =>
    panel.webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, "media", file)));

  panel.webview.html = renderHtml(panel.webview, media("editor.css"), media("editor.js"));

  const pushState = () => {
    const data = readYamlFile<RequestFile>(filePath);
    panel.title = data.name || path.basename(filePath);
    panel.webview.postMessage({ type: "load", data, filePath });
  };

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === "ready") {
      pushState();
      return;
    }
    if (msg.type === "save") {
      saveRequest(filePath, msg.data as RequestFile);
      vscode.window.setStatusBarMessage("X360 Rover: request saved", 2000);
      return;
    }
    if (msg.type === "run") {
      saveRequest(filePath, msg.data as RequestFile);
      const collectionDir = findCollectionRoot(filePath);
      if (!collectionDir) {
        panel.webview.postMessage({ type: "error", message: "Could not find x360.collection.yaml" });
        return;
      }
      panel.webview.postMessage({ type: "running" });
      try {
        const summary = await runCollection({
          collectionDir,
          envName: getEnvName(),
          requestFilter: path.relative(collectionDir, filePath).replaceAll("\\", "/"),
          timeoutMs: vscode.workspace.getConfiguration("x360").get<number>("timeoutMs") || 30000,
          cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        });
        const result = summary.results[0];
        panel.webview.postMessage({ type: "result", result });
      } catch (err) {
        panel.webview.postMessage({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });

  const watcher = fs.watch(filePath, () => {
    try {
      pushState();
    } catch {
      // file may be mid-write
    }
  });
  panel.onDidDispose(() => watcher.close());
}

export function findCollectionRoot(filePath: string): string | undefined {
  let dir = path.dirname(filePath);
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(dir, "x360.collection.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

export function showRunResults(summaryTitle: string, results: RequestRunResult[], passed: number, failed: number): void {
  const panel = vscode.window.createWebviewPanel(
    "x360.results",
    summaryTitle,
    vscode.ViewColumn.Beside,
    { enableScripts: true },
  );
  const rows = results
    .map((r) => {
      const cls = r.passed ? "pass" : "fail";
      return `<tr class="${cls}"><td>${r.passed ? "PASS" : "FAIL"}</td><td>${escapeHtml(r.method)}</td><td>${r.status ?? ""}</td><td>${r.timeMs} ms</td><td>${escapeHtml(r.name)}<div class="muted">${escapeHtml(r.relativePath)}</div>${r.error ? `<div class="err">${escapeHtml(r.error)}</div>` : ""}</td></tr>`;
    })
    .join("");
  panel.webview.html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 16px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    .muted { color: var(--vscode-descriptionForeground); font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--vscode-panel-border); vertical-align: top; }
    tr.pass td:first-child { color: #3dd68c; font-weight: 700; }
    tr.fail td:first-child { color: #f07178; font-weight: 700; }
    .err { color: #f07178; margin-top: 4px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(summaryTitle)}</h1>
  <div class="muted">${passed} passed · ${failed} failed · ${results.length} total</div>
  <table>
    <thead><tr><th>Result</th><th>Method</th><th>Status</th><th>Time</th><th>Request</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}

function renderHtml(webview: vscode.Webview, css: vscode.Uri, js: vscode.Uri): string {
  const nonce = String(Date.now());
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${css}" />
</head>
<body>
  <header class="top">
    <div class="brand">X360 Rover</div>
    <select id="method"></select>
    <input id="url" placeholder="{{baseUrl}}/path" />
    <button id="save">Save</button>
    <button id="send" class="primary">Send</button>
  </header>
  <nav class="tabs" id="tabs">
    <button data-tab="params" class="active">Params</button>
    <button data-tab="headers">Headers</button>
    <button data-tab="auth">Auth</button>
    <button data-tab="body">Body</button>
    <button data-tab="scripts">Scripts</button>
    <button data-tab="tests">Tests</button>
    <button data-tab="extract">Extract</button>
  </nav>
  <section id="panel"></section>
  <section class="response">
    <div class="response-head">
      <strong>Response</strong>
      <span id="status" class="muted">Idle</span>
    </div>
    <pre id="responseBody">Send a request to see the response.</pre>
  </section>
  <script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function collectionFromRequest(filePath: string) {
  const root = findCollectionRoot(filePath);
  return root ? loadCollection(root) : undefined;
}

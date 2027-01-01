import * as vscode from "vscode";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  loadCollection,
  readYamlFile,
  runCollection,
  saveRequest,
  toCurl,
  redactText,
  inspectGrpc,
  obtainOAuthToken,
  readEnvironment,
  loadGlobals,
  loadDotenvFiles,
  entriesFrom,
  enabledValues,
  type AuthConfig,
  type RequestFile,
  type RequestRunResult,
} from "@x360ai/rover-core";
import { openAssistant } from "./chat.js";
import { publishContractDiagnostics } from "./diagnostics.js";
import { editorTlsOptions, pickTlsFile, storeClientCertPassphrase } from "./tls.js";

let contractDiagnostics: vscode.DiagnosticCollection;

export function setContractDiagnostics(collection: vscode.DiagnosticCollection): void {
  contractDiagnostics = collection;
}

const panels = new Map<string, vscode.WebviewPanel>();

export function openRequestEditor(
  context: vscode.ExtensionContext,
  filePath: string,
  getEnvName: () => string | undefined,
  getRunExtras?: () => Promise<{ noEnvironment?: boolean; secretValues?: Record<string, string> }>,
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

  let lastResult: RequestRunResult | undefined;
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
    if (msg.type === "copy") {
      await vscode.env.clipboard.writeText(String(msg.text || ""));
      return;
    }
    if (msg.type === "copyCurl") {
      const data = readYamlFile<RequestFile>(filePath);
      await vscode.env.clipboard.writeText(redactText(toCurl(data)));
      vscode.window.setStatusBarMessage("X360 Rover: curl copied", 2000);
      return;
    }
    if (msg.type === "copyDebug") {
      await vscode.env.clipboard.writeText(redactText(JSON.stringify({ request: readYamlFile(filePath), result: lastResult }, null, 2)));
      vscode.window.setStatusBarMessage("X360 Rover: debug report copied", 2000);
      return;
    }
    if (msg.type === "ask") {
      const data = readYamlFile<RequestFile>(filePath);
      await openAssistant({
        intent: msg.intent || "explain-failure",
        request: data,
        result: lastResult,
        environmentName: getEnvName(),
      });
      return;
    }
    if (msg.type === "pickCert" || msg.type === "pickTls") {
      const kind = (msg.kind || "pfx") as "cert" | "key" | "ca" | "pfx";
      const picked = await pickTlsFile(kind);
      if (picked) {
        const data = readYamlFile<RequestFile>(filePath);
        const tls = { ...(data.request.tls || {}) };
        if (kind === "pfx") tls.pfxFile = picked;
        if (kind === "cert") tls.certFile = picked;
        if (kind === "key") tls.keyFile = picked;
        if (kind === "ca") tls.caFile = picked;
        delete tls.passphrase;
        data.request.tls = tls;
        saveRequest(filePath, data);
        panel.webview.postMessage({ type: "tlsPicked", kind, path: picked });
      }
      return;
    }
    if (msg.type === "storePassphrase") {
      const stored = await storeClientCertPassphrase(context);
      panel.webview.postMessage({
        type: "passphraseStatus",
        ok: stored,
        message: stored ? "Passphrase stored as a secret. It is not written to YAML." : "Passphrase was not changed.",
      });
      return;
    }
    if (msg.type === "pickProto") {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { Proto: ["proto"] },
        openLabel: "Use proto file",
      });
      if (picked?.[0]) panel.webview.postMessage({ type: "protoPicked", path: picked[0].fsPath });
      return;
    }
    if (msg.type === "inspectGrpc") {
      const collectionDir = findCollectionRoot(filePath);
      if (!collectionDir) {
        panel.webview.postMessage({ type: "grpcCatalog", error: "Could not find x360.collection.yaml." });
        return;
      }
      try {
        const services = await inspectGrpc({
          protoPath: msg.protoPath || undefined,
          collectionDir,
          target: msg.target || undefined,
          useReflection: Boolean(msg.useReflection),
        });
        panel.webview.postMessage({ type: "grpcCatalog", services });
      } catch (err) {
        panel.webview.postMessage({
          type: "grpcCatalog",
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }
    if (msg.type === "openAuthDocs") {
      await openAuthDocs(String(msg.section || ""));
      return;
    }
    if (msg.type === "getToken") {
      if (!vscode.workspace.isTrusted) {
        panel.webview.postMessage({ type: "tokenStatus", ok: false, message: "Trust this workspace to get a token." });
        return;
      }
      saveRequest(filePath, msg.data as RequestFile);
      try {
        const extras = getRunExtras ? await getRunExtras() : {};
        await obtainOAuthToken((msg.data as RequestFile).request.auth as AuthConfig, authContext(filePath, getEnvName(), extras));
        panel.webview.postMessage({ type: "tokenStatus", ok: true, message: "Token ready. It stays in memory and is not shown here." });
      } catch (err) {
        panel.webview.postMessage({ type: "tokenStatus", ok: false, message: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    if (msg.type === "run") {
      if (!vscode.workspace.isTrusted) {
        panel.webview.postMessage({ type: "error", message: "This workspace is in Restricted Mode. Trust the workspace to send requests." });
        return;
      }
      saveRequest(filePath, msg.data as RequestFile);
      const collectionDir = findCollectionRoot(filePath);
      if (!collectionDir) {
        panel.webview.postMessage({ type: "error", message: "Could not find x360.collection.yaml. Create a collection first." });
        return;
      }
      panel.webview.postMessage({ type: "running" });
      try {
        const summary = await runCollection({
          collectionDir,
          envName: getEnvName() || undefined,
          ...(getRunExtras ? await getRunExtras() : {}),
          requestFilter: path.relative(collectionDir, filePath).replaceAll("\\", "/"),
          timeoutMs: vscode.workspace.getConfiguration("x360").get<number>("timeoutMs") || 30000,
          cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
          scriptsEnabled: vscode.workspace.isTrusted,
          history: vscode.workspace.getConfiguration("x360").get<boolean>("history") !== false,
          contractPath: vscode.workspace.getConfiguration("x360").get<string>("contract") || undefined,
          http: await editorTlsOptions(context),
        });
        lastResult = summary.results[0];
        if (lastResult?.filePath) publishContractDiagnostics(contractDiagnostics, lastResult.filePath, lastResult.assertions || []);
        panel.webview.postMessage({ type: "result", result: lastResult });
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
  const nonce = crypto.randomBytes(16).toString("base64");
  panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}';" />
  <style nonce="${nonce}">
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 16px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    .muted { color: var(--vscode-descriptionForeground); font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--vscode-panel-border); vertical-align: top; }
    tr.pass td:first-child { color: var(--vscode-testing-iconPassed, var(--vscode-foreground)); font-weight: 700; }
    tr.fail td:first-child { color: var(--vscode-errorForeground); font-weight: 700; }
    .err { color: var(--vscode-errorForeground); margin-top: 4px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(summaryTitle)}</h1>
  <div class="muted">${passed} passed &middot; ${failed} failed &middot; ${results.length} total</div>
  <table>
    <thead><tr><th>Result</th><th>Method</th><th>Status</th><th>Time</th><th>Request</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}

function renderHtml(webview: vscode.Webview, css: vscode.Uri, js: vscode.Uri): string {
  const nonce = crypto.randomBytes(16).toString("base64");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${css}" />
</head>
<body>
  <header class="top">
    <label class="sr" for="protocol">Protocol</label>
    <select id="protocol" aria-label="Protocol">
      <option value="http">HTTP</option>
      <option value="websocket">WebSocket</option>
      <option value="sse">SSE</option>
      <option value="grpc">gRPC</option>
    </select>
    <label class="sr" for="method">Method</label>
    <select id="method" aria-label="HTTP method"></select>
    <label class="sr" for="url">URL</label>
    <input id="url" placeholder="{{baseUrl}}/path" aria-label="Request URL" />
    <button id="save">Save</button>
    <button id="send" class="primary" title="Send (Ctrl+Enter)">Send</button>
  </header>
  <div id="varWarn" class="warn" role="status"></div>
  <nav class="tabs" id="tabs" role="tablist" aria-label="Request sections">
    <button data-tab="params" class="active" role="tab" aria-selected="true">Params</button>
    <button data-tab="messages" role="tab" aria-selected="false" hidden>Messages</button>
    <button data-tab="stream" role="tab" aria-selected="false" hidden>Stream</button>
    <button data-tab="call" role="tab" aria-selected="false" hidden>Call</button>
    <button data-tab="headers" role="tab" aria-selected="false">Headers</button>
    <button data-tab="body" role="tab" aria-selected="false">Body</button>
    <button data-tab="auth" role="tab" aria-selected="false">Auth</button>
    <button data-tab="scripts" role="tab" aria-selected="false">Scripts</button>
    <button data-tab="tests" role="tab" aria-selected="false">Tests</button>
    <button data-tab="extract" role="tab" aria-selected="false">Extract</button>
  </nav>
  <section id="panel" role="tabpanel"></section>
  <section class="response" aria-live="polite">
    <div class="response-head">
      <strong id="responseTitle">Response</strong>
      <span id="status" class="muted">Ready</span>
    </div>
    <div class="toolbar">
      <label class="sr" for="search">Search response</label>
      <input id="search" placeholder="Search response" />
      <button id="copyBody">Copy</button>
      <button id="copyCurl">Copy as curl</button>
      <button id="copyDebug">Copy debug report</button>
      <button id="ask" title="Ask Copilot">Ask Copilot</button>
    </div>
    <ol id="messageLog" class="log" hidden aria-label="Message log"></ol>
    <pre id="responseBody">Send a request to see the response.</pre>
    <details>
      <summary>Timeline</summary>
      <pre id="timeline"></pre>
    </details>
  </section>
  <script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
}

function authContext(
  filePath: string,
  envName: string | undefined,
  extras: { noEnvironment?: boolean; secretValues?: Record<string, string> },
) {
  const root = findCollectionRoot(filePath);
  const dotenv = root ? loadDotenvFiles([path.join(root, ".env")]) : {};
  const collection = root ? loadCollection(root) : undefined;
  const envFile = root && envName && !extras.noEnvironment ? readEnvironment(root, envName) : undefined;
  const envEnabled = envFile ? enabledValues(entriesFrom(envFile)) : { values: {}, secrets: new Set<string>() };
  const globals = root ? loadGlobals(root) : { variables: {}, secrets: [] };
  const globalEnabled = enabledValues(entriesFrom(globals));
  const secretNames = new Set<string>([...(envFile?.secrets || []), ...Object.keys(extras.secretValues || {})]);
  const secretValues = { ...dotenv, ...(extras.secretValues || {}) };
  return {
    vars: {},
    secrets: { names: secretNames, values: secretValues },
    processEnv: process.env,
    scopes: [
      { scope: "environment" as const, values: envEnabled.values, secrets: envEnabled.secrets },
      { scope: "collection" as const, values: { ...(collection?.collection.variables || {}) } },
      { scope: "global" as const, values: globalEnabled.values, secrets: globalEnabled.secrets },
    ],
  };
}

async function openAuthDocs(section: string): Promise<void> {
  const folders = vscode.workspace.workspaceFolders || [];
  for (const folder of folders) {
    const local = path.join(folder.uri.fsPath, "docs", "AUTH.md");
    if (fs.existsSync(local)) {
      const doc = await vscode.workspace.openTextDocument(local);
      const editor = await vscode.window.showTextDocument(doc, { preview: true });
      const line = doc.getText().split(/\r?\n/).findIndex((text) => text.includes(`id="${section}"`));
      if (line >= 0) editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
      return;
    }
  }
  const anchor = section ? `#${section}` : "";
  await vscode.env.openExternal(vscode.Uri.parse(`https://github.com/X360-Technologies/x360-rover/blob/develop/docs/AUTH.md${anchor}`));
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

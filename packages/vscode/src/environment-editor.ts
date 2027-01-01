import * as vscode from "vscode";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  compareEnvironments,
  createEnvironment,
  duplicateEnvironment,
  exportEnvironmentExample,
  importDotenvIntoEnvironment,
  listEnvironments,
  loadGlobals,
  parseBulkAssignments,
  readEnvironment,
  saveGlobals,
  setEnvironmentVariable,
  writeEnvironment,
  type EnvironmentVariable,
} from "@x360ai/rover-core";
import { secretKey } from "./secrets.js";

const panels = new Map<string, vscode.WebviewPanel>();

interface Draft {
  dirty: boolean;
  entries: EnvironmentVariable[];
  title: string;
}

export function openEnvironmentEditor(
  context: vscode.ExtensionContext,
  rootDir: string,
  target: { kind: "environment"; name: string } | { kind: "globals" } | { kind: "collection" },
  hooks: EditorHooks = {},
): void {
  const key = `${rootDir}:${target.kind}:${"name" in target ? target.name : ""}`;
  const existing = panels.get(key);
  if (existing) {
    existing.reveal(vscode.ViewColumn.One);
    return;
  }
  const panel = vscode.window.createWebviewPanel("x360.environment", titleFor(target), vscode.ViewColumn.One, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media"))],
  });
  panels.set(key, panel);
  const draft: Draft = { dirty: false, entries: [], title: titleFor(target) };
  const media = (file: string) => panel.webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, "media", file)));
  panel.webview.html = renderHtml(panel.webview, media("codicon.css"), media("environment.css"), media("environment.js"));

  const push = async (preserveDraft = false) => {
    if (draft.dirty && preserveDraft) return;
    const entries = await loadEntries(context, rootDir, target);
    draft.entries = entries;
    panel.webview.postMessage({
      type: "load",
      data: { mode: "edit", title: draft.title, entries, autoSave: autoSaveMode(), preserveDraft },
    });
  };

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === "ready") await push();
    if (msg.type === "dirty") {
      draft.dirty = true;
      draft.entries = msg.entries as EnvironmentVariable[];
      panel.title = `${draft.title} ●`;
    }
    if (msg.type === "save") {
      await saveEntries(context, rootDir, target, msg.entries as EnvironmentVariable[]);
      draft.dirty = false;
      panel.title = draft.title;
      vscode.window.setStatusBarMessage("X360 Rover: environment saved", 3000);
      panel.webview.postMessage({ type: "saved" });
      await push();
    }
    if (msg.type === "bulk" && target.kind === "environment") {
      const env = readEnvironment(rootDir, target.name);
      const entries = [...(env.entries || [])];
      for (const next of parseBulkAssignments(String(msg.text || ""))) {
        const index = entries.findIndex((entry) => entry.name === next.name);
        if (index >= 0) entries[index] = { ...entries[index], value: next.value, secret: false };
        else entries.push(next);
      }
      writeEnvironment(rootDir, { ...env, entries });
      await push();
    }
    if (msg.type === "importEnv" && target.kind === "environment") {
      const picked = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { Env: ["env"] } });
      if (!picked?.[0]) return;
      importDotenvIntoEnvironment(rootDir, target.name, fs.readFileSync(picked[0].fsPath, "utf8"));
      await push();
    }
    if (msg.type === "exportEnv" && target.kind === "environment") {
      const dest = path.join(rootDir, ".env.example");
      fs.writeFileSync(dest, exportEnvironmentExample(readEnvironment(rootDir, target.name)));
      vscode.window.setStatusBarMessage("X360 Rover: wrote .env.example", 3000);
    }
    if (msg.type === "reveal" || msg.type === "copySecret") {
      const envName = target.kind === "environment" ? target.name : target.kind;
      const value = (await context.secrets.get(secretKey(workspaceId(), rootDir, envName, String(msg.name)))) || "";
      if (msg.type === "copySecret") await vscode.env.clipboard.writeText(value);
      else panel.webview.postMessage({ type: "secret", name: msg.name, value });
    }
  });

  const watcher = fs.watch(rootDir, { recursive: true }, () => {
    void push(true);
  });
  panel.onDidDispose(() => {
    panels.delete(key);
    watcher.close();
    if (!draft.dirty) return;
    void promptSave(draft, async () => {
      await saveEntries(context, rootDir, target, draft.entries);
    });
  });
  void hooks;
}

export interface EditorHooks {
  getActive?: () => string | undefined;
  setActive?: (name: string) => Promise<void>;
}

export function openCompareView(context: vscode.ExtensionContext, rootDir: string, hooks: EditorHooks = {}): void {
  const key = `${rootDir}:compare`;
  const existing = panels.get(key);
  if (existing) {
    existing.reveal(vscode.ViewColumn.One);
    return;
  }
  const panel = vscode.window.createWebviewPanel("x360.compare", "Compare environments", vscode.ViewColumn.One, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media"))],
  });
  panels.set(key, panel);
  const media = (file: string) => panel.webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, "media", file)));
  panel.webview.html = renderHtml(panel.webview, media("codicon.css"), media("environment.css"), media("environment.js"));
  const push = () => {
    const compared = compareEnvironments(rootDir);
    panel.webview.postMessage({
      type: "load",
      data: { mode: "compare", ...compared, active: hooks.getActive?.() || "", autoSave: autoSaveMode() },
    });
  };
  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === "ready") push();
    if (msg.type === "setCompareValue") {
      await setCompareValue(context, rootDir, String(msg.environment), String(msg.name), String(msg.value ?? ""), Boolean(msg.secret));
      push();
    }
    if (msg.type === "addVariable") {
      const name = String(msg.name || "");
      for (const env of listEnvironments(rootDir)) {
        setEnvironmentVariable(rootDir, env.name, { name, value: "", secret: false, enabled: true });
      }
      push();
    }
    if (msg.type === "setActive") await hooks.setActive?.(String(msg.name));
    if (msg.type === "duplicate") {
      const name = await vscode.window.showInputBox({ title: "Duplicate environment", value: `${String(msg.name)}-copy` });
      if (!name) return;
      duplicateEnvironment(rootDir, String(msg.name), name);
      push();
    }
    if (msg.type === "createEnvironment") {
      const name = await vscode.window.showInputBox({ title: "New environment", prompt: "Environment name" });
      if (!name) return;
      createEnvironment(rootDir, name);
      push();
    }
    if (msg.type === "revealCompare") {
      const value = (await context.secrets.get(secretKey(workspaceId(), rootDir, String(msg.environment), String(msg.name)))) || "";
      panel.webview.postMessage({ type: "secret", name: msg.name, value });
    }
  });
  const envDir = path.join(rootDir, "environments");
  const watcher = fs.existsSync(envDir) ? fs.watch(envDir, () => push()) : undefined;
  panel.onDidDispose(() => {
    panels.delete(key);
    watcher?.close();
  });
}

export async function setCompareValue(
  context: vscode.ExtensionContext,
  rootDir: string,
  environment: string,
  name: string,
  value: string,
  secret: boolean,
): Promise<void> {
  if (secret) {
    if (value) await context.secrets.store(secretKey(workspaceId(), rootDir, environment, name), value);
    setEnvironmentVariable(rootDir, environment, { name, secret: true, enabled: true });
    return;
  }
  setEnvironmentVariable(rootDir, environment, { name, value, secret: false, enabled: true });
}

export function refreshEnvironmentPanels(): void {
  for (const panel of panels.values()) panel.webview.postMessage({ type: "ready" });
}

async function loadEntries(
  context: vscode.ExtensionContext,
  rootDir: string,
  target: { kind: "environment"; name: string } | { kind: "globals" } | { kind: "collection" },
): Promise<EnvironmentVariable[]> {
  if (target.kind === "environment") return readEnvironment(rootDir, target.name).entries || [];
  if (target.kind === "globals") return loadGlobals(rootDir).entries || [];
  const { loadCollection } = await import("@x360ai/rover-core");
  const variables = loadCollection(rootDir).collection.variables || {};
  return Object.entries(variables).map(([name, value]) => ({ name, value, secret: false, description: "", enabled: true }));
}

async function saveEntries(
  context: vscode.ExtensionContext,
  rootDir: string,
  target: { kind: "environment"; name: string } | { kind: "globals" } | { kind: "collection" },
  entries: EnvironmentVariable[],
): Promise<void> {
  const cleaned: EnvironmentVariable[] = [];
  for (const entry of entries) {
    if (!entry.name) continue;
    if (entry.secret) {
      if (entry.value) {
        const envName = target.kind === "environment" ? target.name : target.kind;
        await context.secrets.store(secretKey(workspaceId(), rootDir, envName, entry.name), entry.value);
      }
      cleaned.push({ ...entry, value: undefined, secret: true });
    } else {
      cleaned.push({ ...entry, secret: false });
    }
  }
  if (target.kind === "environment") {
    writeEnvironment(rootDir, { kind: "environment", name: target.name, entries: cleaned });
    return;
  }
  if (target.kind === "globals") {
    saveGlobals(rootDir, { kind: "globals", entries: cleaned });
    return;
  }
  const { loadCollection, saveCollection } = await import("@x360ai/rover-core");
  const loaded = loadCollection(rootDir);
  const variables: Record<string, string> = {};
  for (const entry of cleaned) {
    if (entry.enabled === false || entry.secret) continue;
    variables[entry.name] = entry.value || "";
  }
  saveCollection(rootDir, { ...loaded.collection, variables });
}

async function promptSave(draft: Draft, save: () => Promise<void>): Promise<void> {
  if (autoSaveMode() !== "off") {
    await save();
    return;
  }
  const choice = await vscode.window.showWarningMessage(`${draft.title} has unsaved changes.`, "Save", "Don't Save");
  if (choice === "Save") await save();
}

function autoSaveMode(): string {
  return vscode.workspace.getConfiguration("files").get<string>("autoSave") || "off";
}

function titleFor(target: { kind: string; name?: string }): string {
  if (target.kind === "environment") return `Environment ${target.name}`;
  if (target.kind === "globals") return "Global variables";
  return "Collection variables";
}

function workspaceId(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "workspace";
}

function renderHtml(webview: vscode.Webview, codicon: vscode.Uri, css: vscode.Uri, js: vscode.Uri): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <link rel="stylesheet" href="${codicon}" />
  <link rel="stylesheet" href="${css}" />
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
}

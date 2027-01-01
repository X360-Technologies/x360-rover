import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  loadCollection,
  parseYaml,
  routesFromCollection,
  routesFromOpenApi,
  startMockServer,
  type MockHandle,
} from "@x360ai/rover-core";

interface RunningMock {
  source: string;
  handle: MockHandle;
}

const running = new Map<string, RunningMock>();

export class MockTreeProvider implements vscode.TreeDataProvider<MockNode> {
  private readonly changed = new vscode.EventEmitter<MockNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  refresh(): void {
    this.changed.fire(undefined);
  }

  getTreeItem(node: MockNode): vscode.TreeItem {
    return node;
  }

  getChildren(): MockNode[] {
    const nodes: MockNode[] = [];
    for (const folder of vscode.workspace.workspaceFolders || []) {
      const root = folder.uri.fsPath;
      for (const source of findMockSources(root)) {
        const active = running.get(source);
        nodes.push(new MockNode(source, active));
      }
    }
    if (!nodes.length) {
      const empty = new MockNode("", undefined);
      empty.label = "No collection or OpenAPI file found";
      empty.contextValue = "empty";
      return [empty];
    }
    return nodes;
  }
}

class MockNode extends vscode.TreeItem {
  constructor(
    readonly source: string,
    readonly active?: RunningMock,
  ) {
    super(source ? path.basename(source) : "Mocks", vscode.TreeItemCollapsibleState.None);
    if (!source) return;
    this.description = active ? `Running on ${active.handle.port}` : "Stopped";
    this.tooltip = active ? active.handle.url : source;
    this.contextValue = active ? "mock-running" : "mock-stopped";
    this.iconPath = new vscode.ThemeIcon(active ? "debug-start" : "circle-outline");
  }
}

export function registerMocks(context: vscode.ExtensionContext, tree: MockTreeProvider): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("x360.startMock", async (node?: MockNode) => {
      if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage("Trust this workspace to start a mock server.");
        return;
      }
      const source = node?.source || (await pickSource());
      if (!source) return;
      const portText = await vscode.window.showInputBox({
        title: "Mock port",
        value: "4010",
        prompt: "The mock binds to 127.0.0.1. Use 0 for a free port.",
      });
      if (portText === undefined) return;
      const port = Number(portText);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        vscode.window.showErrorMessage("Enter a port from 0 to 65535.");
        return;
      }
      await stopMock(source);
      const routes = loadRoutes(source);
      const handle = await startMockServer(routes, { port, host: "127.0.0.1" });
      running.set(source, { source, handle });
      tree.refresh();
      showMockLog(handle);
      vscode.window.showInformationMessage(`Mock listening on ${handle.url}`);
    }),
    vscode.commands.registerCommand("x360.stopMock", async (node?: MockNode) => {
      const source = node?.source || [...running.keys()][0];
      if (!source) return;
      await stopMock(source);
      tree.refresh();
    }),
    vscode.commands.registerCommand("x360.showMockLog", (node?: MockNode) => {
      const handle = node?.active?.handle || [...running.values()][0]?.handle;
      if (!handle) {
        vscode.window.showInformationMessage("Start a mock to see its request log.");
        return;
      }
      showMockLog(handle);
    }),
    vscode.commands.registerCommand("x360.debugMocks", () =>
      [...running.values()].map((item) => ({ source: item.source, url: item.handle.url, log: item.handle.log })),
    ),
  );
}

async function stopMock(source: string): Promise<void> {
  const current = running.get(source);
  if (!current) return;
  await current.handle.close();
  running.delete(source);
}

function showMockLog(handle: MockHandle): void {
  const panel = vscode.window.createWebviewPanel("x360.mockLog", "Mock request log", vscode.ViewColumn.Beside, {
    enableScripts: false,
  });
  const render = () => {
    const rows = handle.log
      .map((entry: { method: string; url: string; status: number }) => `<tr><td>${escapeHtml(entry.method)}</td><td>${escapeHtml(entry.url)}</td><td>${entry.status}</td></tr>`)
      .join("");
    panel.webview.html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>
      body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 12px; }
      table { width: 100%; border-collapse: collapse; }
      td, th { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
    </style></head><body>
      <h1>Mock request log</h1>
      <p>${escapeHtml(handle.url)} · bound to ${escapeHtml(handle.host)}</p>
      <table><thead><tr><th>Method</th><th>Path</th><th>Status</th></tr></thead><tbody>${rows || "<tr><td colspan=3>No requests yet.</td></tr>"}</tbody></table>
    </body></html>`;
  };
  render();
  const timer = setInterval(render, 1000);
  panel.onDidDispose(() => clearInterval(timer));
}

function loadRoutes(source: string) {
  if (fs.existsSync(path.join(source, "x360.collection.yaml"))) return routesFromCollection(loadCollection(source));
  const text = fs.readFileSync(source, "utf8");
  const doc = text.trim().startsWith("{") ? JSON.parse(text) : parseYaml(text);
  return routesFromOpenApi(doc);
}

function findMockSources(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "x360.collection.yaml") found.push(dir);
      else if (/openapi|swagger/i.test(entry.name) && /\.(json|ya?ml)$/.test(entry.name)) found.push(full);
    }
  };
  walk(root);
  return found;
}

async function pickSource(): Promise<string | undefined> {
  const sources = (vscode.workspace.workspaceFolders || []).flatMap((folder) => findMockSources(folder.uri.fsPath));
  if (!sources.length) {
    vscode.window.showErrorMessage("Open a folder with a collection or OpenAPI file to start a mock.");
    return undefined;
  }
  return vscode.window.showQuickPick(sources, { title: "Start mock from" });
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

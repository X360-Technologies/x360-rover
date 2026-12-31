import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  findCollections,
  importBruno,
  importOpenApi,
  importPostmanCollection,
  loadCollection,
  runCollection,
  saveCollection,
  saveEnvironment,
  saveRequest,
} from "@x360ai/rover-core";
import { CollectionTreeProvider, type RequestNode, type TreeNode } from "./tree.js";
import { findCollectionRoot, openRequestEditor, showRunResults } from "./editor.js";
import { registerCopilotIntegration } from "./copilot.js";
import { PRODUCT_NAME } from "./product.js";

let currentEnv: string | undefined;
let statusBar: vscode.StatusBarItem;

export function activate(context: vscode.ExtensionContext): void {
  const tree = new CollectionTreeProvider();
  tree.refresh();
  vscode.window.registerTreeDataProvider("x360.collections", tree);
  registerCopilotIntegration(context);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "x360.selectEnvironment";
  statusBar.tooltip = `${PRODUCT_NAME} environment`;
  updateStatusBar();
  statusBar.show();
  context.subscriptions.push(statusBar);

  const refresh = () => {
    tree.refresh();
    updateStatusBar();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("x360.refresh", refresh),
    vscode.commands.registerCommand("x360.newCollection", () => newCollection(refresh)),
    vscode.commands.registerCommand("x360.newRequest", (node?: TreeNode) => newRequest(node, refresh)),
    vscode.commands.registerCommand("x360.openRequest", (node: RequestNode | vscode.Uri) => {
      const filePath = node instanceof vscode.Uri ? node.fsPath : node.filePath;
      openRequestEditor(context, filePath, () => currentEnv);
    }),
    vscode.commands.registerCommand("x360.runRequest", async (node?: RequestNode) => {
      const editorPath = vscode.window.activeTextEditor?.document.uri.fsPath;
      const filePath = node?.filePath || editorPath;
      if (!filePath || !filePath.endsWith(".x360.yaml")) {
        vscode.window.showErrorMessage("Open an X360 request to run it.");
        return;
      }
      openRequestEditor(context, filePath, () => currentEnv);
    }),
    vscode.commands.registerCommand("x360.runCollection", async (node?: TreeNode) => {
      const root = collectionRootFromNode(node);
      if (!root) {
        vscode.window.showErrorMessage("Select a collection to run.");
        return;
      }
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `${PRODUCT_NAME}: running collection` },
        async () => {
          const summary = await runCollection({
            collectionDir: root,
            envName: currentEnv,
            cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
          });
          showRunResults(
            `${PRODUCT_NAME} · ${summary.collection}`,
            summary.results,
            summary.passed,
            summary.failed,
          );
        },
      );
    }),
    vscode.commands.registerCommand("x360.selectEnvironment", async () => {
      const roots = allCollectionRoots();
      const names = new Set<string>();
      for (const root of roots) {
        try {
          for (const env of loadCollection(root).environments) names.add(env.name);
        } catch {
          // ignore
        }
      }
      const pick = await vscode.window.showQuickPick(["(none)", ...[...names].sort()], {
        title: `${PRODUCT_NAME} environment`,
      });
      if (!pick) return;
      currentEnv = pick === "(none)" ? undefined : pick;
      updateStatusBar();
    }),
    vscode.commands.registerCommand("x360.import", () => importCollection(refresh)),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.fileName.endsWith(".yaml") || doc.fileName.endsWith(".yml")) refresh();
    }),
  );

  const yamlWatcher = vscode.workspace.createFileSystemWatcher("**/*.{yaml,yml}");
  yamlWatcher.onDidCreate(refresh);
  yamlWatcher.onDidDelete(refresh);
  context.subscriptions.push(yamlWatcher);

  vscode.workspace.onDidOpenTextDocument((doc) => {
    if (doc.fileName.endsWith(".x360.yaml") && !doc.fileName.endsWith("x360.collection.yaml") && !doc.fileName.endsWith("x360.folder.yaml")) {
      openRequestEditor(context, doc.fileName, () => currentEnv);
    }
  });
}

export function deactivate(): void {}

function updateStatusBar(): void {
  statusBar.text = `$(server-environment) X360 Rover: ${currentEnv || "no env"}`;
}

function allCollectionRoots(): string[] {
  const roots: string[] = [];
  for (const folder of vscode.workspace.workspaceFolders || []) {
    roots.push(...findCollections(folder.uri.fsPath));
  }
  return roots;
}

function collectionRootFromNode(node?: TreeNode): string | undefined {
  if (node && "rootDir" in node) return node.rootDir;
  const roots = allCollectionRoots();
  return roots[0];
}

async function newCollection(refresh: () => void): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    vscode.window.showErrorMessage("Open a folder to create a collection.");
    return;
  }
  const name = await vscode.window.showInputBox({ prompt: "Collection name", value: "api" });
  if (!name) return;
  const dest = path.join(folder.uri.fsPath, name);
  fs.mkdirSync(path.join(dest, "environments"), { recursive: true });
  saveCollection(dest, { kind: "collection", name, version: 1, baseUrl: "{{baseUrl}}" });
  saveEnvironment(dest, {
    kind: "environment",
    name: "local",
    variables: { baseUrl: "https://jsonplaceholder.typicode.com" },
  });
  saveRequest(path.join(dest, "get-example.x360.yaml"), {
    kind: "request",
    name: "Get example",
    seq: 1,
    request: { method: "GET", url: "/posts/1", body: { type: "none" }, auth: { type: "none" } },
    tests: [{ name: "status is 200", expression: "res.status === 200" }],
  });
  refresh();
}

async function newRequest(node: TreeNode | undefined, refresh: () => void): Promise<void> {
  const root = collectionRootFromNode(node);
  if (!root) {
    vscode.window.showErrorMessage("Create or open a collection first.");
    return;
  }
  const name = await vscode.window.showInputBox({ prompt: "Request name", value: "New request" });
  if (!name) return;
  const folder = node?.kind === "folder" ? path.join(root, node.relativePath) : root;
  const file = path.join(folder, `${slug(name)}.x360.yaml`);
  saveRequest(file, {
    kind: "request",
    name,
    seq: 1,
    request: { method: "GET", url: "/", body: { type: "none" }, auth: { type: "inherit" } },
  });
  refresh();
}

async function importCollection(refresh: () => void): Promise<void> {
  const format = await vscode.window.showQuickPick(["bruno", "postman", "openapi"], {
    title: `Import into ${PRODUCT_NAME}`,
  });
  if (!format) return;
  const source = await vscode.window.showOpenDialog({
    canSelectFiles: format !== "bruno",
    canSelectFolders: format === "bruno",
    canSelectMany: false,
  });
  if (!source?.[0]) return;
  const dest = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    openLabel: "Import here",
  });
  if (!dest?.[0]) return;
  const src = source[0].fsPath;
  const out = dest[0].fsPath;
  if (format === "bruno") importBruno(src, out);
  else if (format === "postman") importPostmanCollection(src, out);
  else importOpenApi(src, out);
  refresh();
  vscode.window.showInformationMessage(`Imported ${format} collection.`);
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "request";
}

export { findCollectionRoot };

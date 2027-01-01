import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  findCollections,
  importBruno,
  importInsomnia,
  importOpenApi,
  importPostmanCollection,
  loadCollection,
  runCollection,
  runWorkflow,
  workflowTimeline,
  saveCollection,
  saveEnvironment,
  saveRequest,
} from "@x360ai/rover-core";
import { CollectionTreeProvider, type RequestNode, type TreeNode } from "./tree.js";
import { EnvironmentTreeProvider, type EnvNode } from "./env-tree.js";
import { openCompareView, openEnvironmentEditor } from "./environment-editor.js";
import { secretKey } from "./secrets.js";
import { registerHttpSupport } from "./http-support.js";
import { MockTreeProvider, registerMocks } from "./mocks.js";
import { WorkflowTreeProvider, type WorkflowNode } from "./workflow-tree.js";
import {
  createEnvironment,
  deleteEnvironment,
  duplicateEnvironment,
  readEnvironment,
  renameEnvironment,
} from "@x360ai/rover-core";
import { findCollectionRoot, openRequestEditor, setContractDiagnostics, showRunResults } from "./editor.js";
import { CLIENT_CERT_PASSPHRASE_SECRET, editorTlsOptions, storeClientCertPassphrase } from "./tls.js";
import { registerCopilotIntegration } from "./copilot.js";
import { PRODUCT_NAME } from "./product.js";
import { registerVariableDiagnostics } from "./diagnostics.js";
import { openAssistant } from "./chat.js";
import { buildAiContext } from "./ai-context.js";
import { readYamlFile, requestFromCurl, toCurl, redactText, type RequestFile } from "@x360ai/rover-core";

let currentEnv: string | undefined;
let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;

export function activate(context: vscode.ExtensionContext): void {
  const tree = new CollectionTreeProvider();
  tree.refresh();
  vscode.window.registerTreeDataProvider("x360.collections", tree);
  currentEnv = context.workspaceState.get<string | undefined>("x360.activeEnv");
  const envTree = new EnvironmentTreeProvider(() => currentEnv);
  envTree.refresh();
  vscode.window.registerTreeDataProvider("x360.environments", envTree);
  registerCopilotIntegration(context);
  const diagnostics = registerVariableDiagnostics(context, () => currentEnv);
  setContractDiagnostics(diagnostics);
  registerHttpSupport(context);
  const mockTree = new MockTreeProvider();
  vscode.window.registerTreeDataProvider("x360.mocks", mockTree);
  registerMocks(context, mockTree);
  const workflowTree = new WorkflowTreeProvider();
  vscode.window.registerTreeDataProvider("x360.workflows", workflowTree);
  output = vscode.window.createOutputChannel("X360 Rover");
  context.subscriptions.push(output);
  output.appendLine("X360 Rover is ready.");

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "x360.selectEnvironment";
  statusBar.tooltip = `${PRODUCT_NAME} environment`;
  updateStatusBar();
  statusBar.show();
  context.subscriptions.push(statusBar);

  const refresh = () => {
    tree.refresh();
    envTree.refresh();
    workflowTree.refresh();
    updateStatusBar();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("x360.refresh", refresh),
    vscode.commands.registerCommand("x360.newCollection", () => newCollection(refresh)),
    vscode.commands.registerCommand("x360.newRequest", (node?: TreeNode) => newRequest(node, refresh)),
    vscode.commands.registerCommand("x360.openRequest", (node: RequestNode | vscode.Uri) => {
      const filePath = node instanceof vscode.Uri ? node.fsPath : node.filePath;
      openRequestEditor(context, filePath, () => currentEnv || undefined, async () => {
        const root = collectionRootFromNode();
        return {
          noEnvironment: currentEnv === "",
          secretValues: root ? await loadEditorSecrets(context, root, currentEnv) : {},
        };
      });
    }),
    vscode.commands.registerCommand("x360.runRequest", async (node?: RequestNode) => {
      const editorPath = vscode.window.activeTextEditor?.document.uri.fsPath;
      const filePath = node?.filePath || editorPath;
      if (!filePath || !filePath.endsWith(".x360.yaml")) {
        vscode.window.showErrorMessage("Open an X360 request to run it.");
        return;
      }
      openRequestEditor(context, filePath, () => currentEnv || undefined, async () => {
        const root = collectionRootFromNode();
        return {
          noEnvironment: currentEnv === "",
          secretValues: root ? await loadEditorSecrets(context, root, currentEnv) : {},
        };
      });
    }),
    vscode.commands.registerCommand("x360.runWorkflow", async (node?: WorkflowNode) => {
      if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage("Trust this workspace to run X360 Rover workflows.");
        return;
      }
      const picked = node || workflowTree.getChildren()[0];
      if (!picked) {
        vscode.window.showErrorMessage("No workflow file found. Add x360.workflow.yaml to a collection.");
        return;
      }
      const summary = await runWorkflow({
        workflowPath: picked.filePath,
        collectionDir: picked.collectionDir,
        envName: currentEnv || undefined,
        secretValues: await loadEditorSecrets(context, picked.collectionDir, currentEnv),
        scriptsEnabled: vscode.workspace.isTrusted,
        http: await editorTlsOptions(context),
      });
      const panel = vscode.window.createWebviewPanel("x360.workflow", picked.name, vscode.ViewColumn.Beside, { enableScripts: true });
      const rows = summary.results
        .map((result) => {
          const extracts = Object.entries(result.extracts || {}).map(([name, value]) => `${name}=${value}`).join(", ");
          const mark = result.skipped ? "Skipped" : result.passed ? "Passed" : "Failed";
          const attempts = result.pollAttempts ? ` · ${result.pollAttempts} attempts` : "";
          return `<li><strong>${mark}</strong> ${escapeHtml(result.name)} · ${result.status ?? ""} · ${result.timeMs} ms${attempts}${extracts ? ` · ${escapeHtml(extracts)}` : ""}${result.passed || result.skipped ? "" : ` <button data-step="${escapeHtml(result.name)}">Ask Copilot</button>`}</li>`;
        })
        .join("");
      panel.webview.html = `<!DOCTYPE html><html><body><h1>${escapeHtml(picked.name)}</h1><ol>${rows}</ol><script>
        const vscode = acquireVsCodeApi();
        document.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => vscode.postMessage({ type: "ask", step: button.dataset.step })));
      </script></body></html>`;
      panel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type !== "ask") return;
        const failed = summary.results.find((result) => result.name === msg.step);
        await openAssistant({ intent: "explain-failure", result: failed, environmentName: currentEnv });
      });
      output.appendLine(workflowTimeline(summary));
      return summary;
    }),
    vscode.commands.registerCommand("x360.debugListWorkflows", () => workflowTree.getChildren().map((node) => node.name)),
    vscode.commands.registerCommand("x360.runCollection", async (node?: TreeNode) => {
      const root = collectionRootFromNode(node);
      if (!root) {
        vscode.window.showErrorMessage("Select a collection to run.");
        return;
      }
      if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage("Trust this workspace to run X360 Rover collections.");
        return;
      }
      output.appendLine("Running collection");
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: `${PRODUCT_NAME}: running collection` },
        async () => {
          const summary = await runCollection({
            collectionDir: root,
            envName: currentEnv || undefined,
            noEnvironment: currentEnv === "",
            secretValues: await loadEditorSecrets(context, root, currentEnv),
            cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
            scriptsEnabled: vscode.workspace.isTrusted,
            http: await editorTlsOptions(context),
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
        title: "Environment",
        placeHolder: "Choose the environment used when sending requests",
      });
      if (!pick) return;
      currentEnv = pick === "(none)" ? "" : pick;
      await context.workspaceState.update("x360.activeEnv", currentEnv);
      refresh();
    }),
    vscode.commands.registerCommand("x360.openEnvironment", (node: EnvNode) => {
      if (node?.kind === "environment") openEnvironmentEditor(context, node.rootDir, { kind: "environment", name: node.name });
    }),
    vscode.commands.registerCommand("x360.newEnvironment", async (node?: EnvNode) => {
      const root = node?.rootDir || collectionRootFromNode();
      if (!root) return;
      const name = await vscode.window.showInputBox({ title: "New environment", prompt: "Environment name" });
      if (!name) return;
      createEnvironment(root, name);
      refresh();
      openEnvironmentEditor(context, root, { kind: "environment", name });
    }),
    vscode.commands.registerCommand("x360.duplicateEnvironment", async (node: EnvNode) => {
      if (node?.kind !== "environment") return;
      const name = await vscode.window.showInputBox({ title: "Duplicate environment", value: `${node.name}-copy` });
      if (!name) return;
      duplicateEnvironment(node.rootDir, node.name, name);
      refresh();
    }),
    vscode.commands.registerCommand("x360.renameEnvironment", async (node: EnvNode) => {
      if (node?.kind !== "environment") return;
      const name = await vscode.window.showInputBox({ title: "Rename environment", value: node.name });
      if (!name || name === node.name) return;
      renameEnvironment(node.rootDir, node.name, name);
      if (currentEnv === node.name) {
        currentEnv = name;
        await context.workspaceState.update("x360.activeEnv", currentEnv);
      }
      refresh();
    }),
    vscode.commands.registerCommand("x360.deleteEnvironment", async (node: EnvNode) => {
      if (node?.kind !== "environment") return;
      const confirm = await vscode.window.showWarningMessage(`Delete environment ${node.name}?`, { modal: true }, "Delete");
      if (confirm !== "Delete") return;
      deleteEnvironment(node.rootDir, node.name);
      if (currentEnv === node.name) {
        currentEnv = "";
        await context.workspaceState.update("x360.activeEnv", currentEnv);
      }
      refresh();
    }),
    vscode.commands.registerCommand("x360.setActiveEnvironment", async (node: EnvNode) => {
      if (node?.kind !== "environment") return;
      currentEnv = node.name;
      await context.workspaceState.update("x360.activeEnv", currentEnv);
      refresh();
    }),
    vscode.commands.registerCommand("x360.compareEnvironments", (node?: EnvNode) => {
      const root = node?.rootDir || collectionRootFromNode();
      if (root) {
        openCompareView(context, root, {
          getActive: () => currentEnv,
          setActive: async (name) => {
            currentEnv = name;
            await context.workspaceState.update("x360.activeEnv", currentEnv);
            refresh();
          },
        });
      }
    }),
    vscode.commands.registerCommand("x360.editCollectionVariables", (node?: EnvNode) => {
      const root = node?.rootDir || collectionRootFromNode();
      if (root) openEnvironmentEditor(context, root, { kind: "collection" });
    }),
    vscode.commands.registerCommand("x360.editGlobalVariables", (node?: EnvNode) => {
      const root = node?.rootDir || collectionRootFromNode();
      if (root) openEnvironmentEditor(context, root, { kind: "globals" });
    }),
    vscode.commands.registerCommand("x360.createVariableInActiveEnvironment", async (filePath: string, name: string) => {
      const root = collectionRootFromNode();
      if (!root) return;
      const envName = currentEnv || readFirstEnv(root);
      if (!envName) {
        vscode.window.showErrorMessage("Create an environment before adding a variable.");
        return;
      }
      const value = await vscode.window.showInputBox({ title: `Create ${name}`, prompt: "Value for the active environment" });
      if (value == null) return;
      const { setEnvironmentVariable } = await import("@x360ai/rover-core");
      setEnvironmentVariable(root, envName, { name, value, secret: false, enabled: true });
      refresh();
    }),
    vscode.commands.registerCommand("x360.debugEnvironment", async (action: string, root: string, name: string, extra?: string) => {
      if (action === "create") return createEnvironment(root, name);
      if (action === "duplicate") return duplicateEnvironment(root, name, String(extra));
      if (action === "rename") return renameEnvironment(root, name, String(extra));
      if (action === "delete") {
        deleteEnvironment(root, name);
        return true;
      }
      if (action === "read") return readEnvironment(root, name);
      if (action === "secretKey") return secretKey(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "", root, name, String(extra));
      if (action === "setCompare") {
        const { setCompareValue } = await import("./environment-editor.js");
        await setCompareValue(context, root, name, String(extra), "edited-from-compare", false);
        return true;
      }
      if (action === "storeSecret") {
        await context.secrets.store(secretKey(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "", root, name, String(extra)), "stored-secret-value");
        return true;
      }
      return undefined;
    }),
    vscode.commands.registerCommand("x360.import", () => importCollection(refresh)),
    vscode.commands.registerCommand("x360.pasteCurl", () => pasteCurl(refresh)),
    vscode.commands.registerCommand("x360.copyCurl", async () => {
      const filePath = vscode.window.activeTextEditor?.document.uri.fsPath;
      if (!filePath?.endsWith(".x360.yaml")) return;
      await vscode.env.clipboard.writeText(redactText(toCurl(readYamlFile<RequestFile>(filePath))));
    }),
    vscode.commands.registerCommand("x360.debugRunRequest", async (filePath: string) => {
      if (!vscode.workspace.isTrusted) return { passed: false, error: "Trust this workspace to run requests." };
      const root = collectionRootFromNode(undefined);
      if (!root) return { passed: false, error: "no collection" };
      const summary = await runCollection({
        collectionDir: root,
        envName: currentEnv || undefined,
        noEnvironment: currentEnv === "",
        secretValues: await loadEditorSecrets(context, root, currentEnv),
        requestFilter: path.relative(root, filePath).replaceAll("\\", "/"),
        cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        scriptsEnabled: vscode.workspace.isTrusted,
        http: await editorTlsOptions(context),
      });
      return summary.results[0];
    }),
    ...(context.extensionMode === vscode.ExtensionMode.Test
      ? [
          vscode.commands.registerCommand("x360.debugStoreCertPassphrase", async (value: string) => {
            await context.secrets.store(CLIENT_CERT_PASSPHRASE_SECRET, value);
            return true;
          }),
        ]
      : []),
    vscode.commands.registerCommand("x360.debugTrust", () => ({
      trusted: vscode.workspace.isTrusted,
      scriptsEnabled: vscode.workspace.isTrusted,
      mocksEnabled: vscode.workspace.isTrusted,
      httpRunEnabled: vscode.workspace.isTrusted,
    })),
    vscode.commands.registerCommand("x360.debugChatRoute", async () => {
      const commands = await vscode.commands.getCommands(true);
      const cursor = /cursor/i.test(vscode.env.appName) || vscode.env.uriScheme === "cursor";
      if (cursor && commands.includes("cursor.startComposerPrompt")) return "cursor.startComposerPrompt";
      if (cursor) return "clipboard";
      if (commands.includes("workbench.action.chat.open")) return "workbench.action.chat.open";
      return "clipboard";
    }),
    vscode.commands.registerCommand("x360.debugAiContext", (secret: string) => {
      return buildAiContext({
        intent: "explain-failure",
        environmentVariableNames: ["API_TOKEN"],
        secretValues: [secret],
        result: {
          name: "Demo",
          relativePath: "demo.x360.yaml",
          method: "GET",
          url: "https://example.test",
          timeMs: 1,
          passed: false,
          assertions: [{ name: "status", passed: false, error: secret }],
          extracts: {},
          logs: [],
          error: `Bearer ${secret}`,
        },
      });
    }),
    vscode.commands.registerCommand("x360.askCopilot", async () => {
      const filePath = vscode.window.activeTextEditor?.document.uri.fsPath;
      const request = filePath?.endsWith(".x360.yaml") ? readYamlFile<RequestFile>(filePath) : undefined;
      await openAssistant({ intent: "explain-failure", request, environmentName: currentEnv });
    }),
    vscode.commands.registerCommand("x360.reportIssue", async () => {
      const body = redactText(`X360 Rover issue\nApp: ${vscode.env.appName}\nVersion: ${vscode.version}\nEnvironment: ${currentEnv || "none"}`);
      await vscode.env.clipboard.writeText(body);
      await vscode.env.openExternal(vscode.Uri.parse("https://github.com/X360-Technologies/x360-rover/issues/new"));
    }),
    vscode.commands.registerCommand("x360.configureMcp", () => configureMcp()),
    vscode.commands.registerCommand("x360.openWalkthrough", () =>
      vscode.commands.executeCommand("workbench.action.openWalkthrough", "x360aitech.x360-rover#x360.welcome", false),
    ),
    vscode.commands.registerCommand("x360.pickClientCert", async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { Certificate: ["pfx", "p12"] },
        openLabel: "Use certificate",
      });
      if (!picked?.[0]) return;
      await vscode.workspace.getConfiguration("x360").update("clientCert", picked[0].fsPath, vscode.ConfigurationTarget.Workspace);
      await storeClientCertPassphrase(context);
      vscode.window.showInformationMessage("Client certificate selected. The passphrase is stored as a secret and is not written to YAML.");
    }),
    vscode.commands.registerCommand("x360.storeSecret", async () => {
      const name = await vscode.window.showInputBox({ title: "Secret name", prompt: "Name only. The value is stored in the editor secret store." });
      if (!name) return;
      const value = await vscode.window.showInputBox({ title: "Secret value", password: true, prompt: "Stored in SecretStorage, never in settings or YAML." });
      if (value == null) return;
      await context.secrets.store(`x360.${name}`, value);
    }),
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
      openRequestEditor(context, doc.fileName, () => currentEnv || undefined, async () => {
        const root = collectionRootFromNode();
        return {
          noEnvironment: currentEnv === "",
          secretValues: root ? await loadEditorSecrets(context, root, currentEnv) : {},
        };
      });
    }
  });
}

export function deactivate(): void {}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function readFirstEnv(root: string): string | undefined {
  try {
    return readEnvironment(root, loadCollection(root).environments[0]?.name || "").name;
  } catch {
    return undefined;
  }
}

function updateStatusBar(): void {
  statusBar.text = `X360: ${currentEnv ? currentEnv : "no env"}`;
}

async function loadEditorSecrets(
  context: vscode.ExtensionContext,
  root: string,
  envName: string | undefined,
): Promise<Record<string, string>> {
  if (!envName) return {};
  const values: Record<string, string> = {};
  try {
    const env = readEnvironment(root, envName);
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";
    for (const name of env.secrets || []) {
      const stored = await context.secrets.get(secretKey(workspace, root, envName, name));
      if (stored) values[name] = stored;
    }
  } catch {
    return values;
  }
  return values;
}

async function pasteCurl(refresh: () => void): Promise<void> {
  const curl = await vscode.window.showInputBox({ title: "Paste a curl command", placeHolder: "curl https://api.example.com/items" });
  if (!curl) return;
  const root = collectionRootFromNode();
  if (!root) {
    vscode.window.showErrorMessage("Create a collection before pasting curl.");
    return;
  }
  const request = requestFromCurl(curl);
  const file = path.join(root, "pasted-curl.x360.yaml");
  saveRequest(file, request);
  refresh();
}

async function configureMcp(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    vscode.window.showErrorMessage("Open a folder to write MCP configuration.");
    return;
  }
  const target = /cursor/i.test(vscode.env.appName) ? ".cursor/mcp.json" : ".vscode/mcp.json";
  const file = path.join(folder.uri.fsPath, target);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const config = {
    mcpServers: {
      "x360-rover": { command: "x360-rover", args: ["mcp"] },
    },
  };
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  vscode.window.setStatusBarMessage(`X360 Rover: wrote ${target}`, 3000);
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
  const folder = node?.kind === "folder" ? path.join(root, node.relativePath) : root;
  let name = "New request";
  let file = path.join(folder, "new-request.x360.yaml");
  let n = 2;
  while (fs.existsSync(file)) {
    name = `New request ${n}`;
    file = path.join(folder, `new-request-${n}.x360.yaml`);
    n += 1;
  }
  saveRequest(file, {
    kind: "request",
    name,
    seq: 1,
    request: { method: "GET", url: "/", body: { type: "none" }, auth: { type: "inherit" } },
  });
  refresh();
}

async function importCollection(refresh: () => void): Promise<void> {
  const format = await vscode.window.showQuickPick(["bruno", "postman", "insomnia", "openapi"], {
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
  else if (format === "insomnia") importInsomnia(src, out);
  else importOpenApi(src, out);
  refresh();
  vscode.window.showInformationMessage(`Imported ${format} collection.`);
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "request";
}

export { findCollectionRoot };

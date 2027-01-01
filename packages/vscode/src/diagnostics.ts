import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import { loadCollection, loadGlobals, readEnvironment, resolveVariable } from "@x360ai/rover-core";

const VAR_RE = /\{\{\s*([^}]+?)\s*\}\}/g;

export function registerVariableDiagnostics(
  context: vscode.ExtensionContext,
  getActiveEnv: () => string | undefined = () => undefined,
): vscode.DiagnosticCollection {
  const collection = vscode.languages.createDiagnosticCollection("x360");
  context.subscriptions.push(collection);

  const refresh = (doc: vscode.TextDocument) => {
    if (!doc.fileName.endsWith(".x360.yaml")) return;
    const known = knownVariables(doc);
    const diagnostics: vscode.Diagnostic[] = [];
    for (let line = 0; line < doc.lineCount; line++) {
      const text = doc.lineAt(line).text;
      VAR_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = VAR_RE.exec(text))) {
        const name = match[1].trim();
        if (name.startsWith("process.env.") || name.startsWith("secret:")) continue;
        if (known.has(name)) continue;
        const start = match.index;
        diagnostics.push(
          new vscode.Diagnostic(
            new vscode.Range(line, start, line, start + match[0].length),
            `Variable {{${name}}} is not defined in the collection or environment. Set it before sending.`,
            vscode.DiagnosticSeverity.Warning,
          ),
        );
      }
    }
    collection.set(doc.uri, diagnostics);
  };

  for (const doc of vscode.workspace.textDocuments) refresh(doc);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument((event) => refresh(event.document)),
    vscode.languages.registerHoverProvider({ pattern: "**/*.x360.yaml" }, {
      provideHover(doc, position) {
        const range = doc.getWordRangeAtPosition(position, /\{\{\s*[^}]+\s*\}\}/);
        if (!range) return undefined;
        const name = doc.getText(range).replace(/^\{\{\s*|\s*\}\}$/g, "");
        const resolved = describeVariable(doc, name, getActiveEnv());
        return new vscode.Hover(resolved, range);
      },
    }),
    vscode.languages.registerCompletionItemProvider({ pattern: "**/*.x360.yaml" }, {
      provideCompletionItems(doc) {
        return [...knownVariables(doc)].map((name) => {
          const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Variable);
          item.insertText = name;
          item.detail = "X360 Rover variable";
          return item;
        });
      },
    }, "{"),
    vscode.languages.registerCodeActionsProvider({ pattern: "**/*.x360.yaml" }, {
      provideCodeActions(doc, _range, context) {
        const actions: vscode.CodeAction[] = [];
        for (const diagnostic of context.diagnostics) {
          if (diagnostic.source === "x360-contract") {
            const fix = new vscode.CodeAction("Ask Copilot to fix", vscode.CodeActionKind.QuickFix);
            fix.command = { command: "x360.askCopilot", title: "Ask Copilot to fix", arguments: [] };
            fix.diagnostics = [diagnostic];
            actions.push(fix);
            continue;
          }
          const match = diagnostic.message.match(/\{\{([^}]+)\}\}/);
          if (!match) continue;
          const action = new vscode.CodeAction(`Create variable ${match[1]} in the active environment`, vscode.CodeActionKind.QuickFix);
          action.command = { command: "x360.createVariableInActiveEnvironment", title: "Create variable", arguments: [doc.uri.fsPath, match[1]] };
          action.diagnostics = [diagnostic];
          actions.push(action);
        }
        return actions;
      },
    }),
  );
  return collection;
}

export function publishContractDiagnostics(
  collection: vscode.DiagnosticCollection,
  filePath: string,
  assertions: Array<{ name: string; passed: boolean; error?: string }>,
): void {
  const issues = assertions.filter((item) => item.name.startsWith("contract:") && !item.passed);
  const diagnostics = issues.map(
    (item) =>
      new vscode.Diagnostic(
        new vscode.Range(0, 0, 0, 1),
        item.error || item.name,
        vscode.DiagnosticSeverity.Error,
      ),
  );
  for (const diagnostic of diagnostics) diagnostic.source = "x360-contract";
  collection.set(vscode.Uri.file(filePath), diagnostics);
}

function describeVariable(doc: vscode.TextDocument, name: string, activeEnv: string | undefined): string {
  const root = collectionRoot(doc);
  if (!root) return `{{${name}}} is not defined.`;
  try {
    const loaded = loadCollection(root);
    const envName = activeEnv || loaded.environments[0]?.name;
    const env = envName ? readEnvironment(root, envName) : undefined;
    const globals = loadGlobals(root);
    const resolved = resolveVariable(name, {
      vars: {},
      secrets: { values: {}, names: new Set(env?.secrets || []) },
      processEnv: process.env,
      scopes: [
        { scope: "environment", values: env?.variables || {}, secrets: new Set(env?.secrets || []) },
        { scope: "collection", values: loaded.collection.variables || {} },
        { scope: "global", values: globals.variables || {}, secrets: new Set(globals.secrets || []) },
      ],
    });
    if (resolved.scope === "missing" || resolved.value === undefined) {
      return `{{${name}}} is not defined. Create it in the active environment.`;
    }
    const shown = resolved.secret ? "***" : resolved.value;
    return `{{${name}}} = ${shown}\n\nScope: ${resolved.scope}`;
  } catch {
    return knownVariables(doc).has(name) ? `{{${name}}} is defined.` : `{{${name}}} is not defined.`;
  }
}

function collectionRoot(doc: vscode.TextDocument): string | undefined {
  let dir = path.dirname(doc.uri.fsPath);
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "x360.collection.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

function knownVariables(doc: vscode.TextDocument): Set<string> {
  const names = new Set<string>();
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  if (!folder) return names;
  // Names only. Values stay out of the editor UI.
  let dir = path.dirname(doc.uri.fsPath);
  for (let i = 0; i < 8; i++) {
    const collection = path.join(dir, "x360.collection.yaml");
    if (fs.existsSync(collection)) {
      collectNames(fs.readFileSync(collection, "utf8"), names);
      const envDir = path.join(dir, "environments");
      if (fs.existsSync(envDir)) {
        for (const file of fs.readdirSync(envDir)) {
          if (file.endsWith(".yaml") || file.endsWith(".yml")) {
            collectNames(fs.readFileSync(path.join(envDir, file), "utf8"), names);
          }
        }
      }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return names;
}

function collectNames(text: string, names: Set<string>): void {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s{2}([A-Za-z0-9_.-]+):/);
    if (match) names.add(match[1]);
    const secret = line.match(/^\s*-\s+([A-Za-z0-9_.-]+)\s*$/);
    if (secret) names.add(secret[1]);
  }
}

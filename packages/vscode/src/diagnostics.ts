import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";

const VAR_RE = /\{\{\s*([^}]+?)\s*\}\}/g;

export function registerVariableDiagnostics(context: vscode.ExtensionContext): vscode.DiagnosticCollection {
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
        const known = knownVariables(doc);
        const text = known.has(name)
          ? `{{${name}}} is defined. The value is not shown here.`
          : `{{${name}}} is not defined in the current collection or environment.`;
        return new vscode.Hover(text, range);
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
  );
  return collection;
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

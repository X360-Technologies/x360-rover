import * as vscode from "vscode";
import * as fs from "node:fs";
import { parseHttpFile, runHttpFile } from "@x360ai/rover-core";
import { showRunResults } from "./editor.js";

export function registerHttpSupport(context: vscode.ExtensionContext): void {
  const selector = [{ language: "http" }, { pattern: "**/*.http" }, { pattern: "**/*.rest" }];
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(selector, {
      provideCodeLenses(document) {
        const parsed = parseHttpFile(document.getText());
        const lenses: vscode.CodeLens[] = [
          new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: "Run all", command: "x360.runHttpFile", arguments: [document.uri] }),
        ];
        for (const request of parsed.requests) {
          const line = document.getText().split(/\r?\n/).findIndex((text) => text.includes(request.url));
          if (line >= 0) {
            lenses.push(new vscode.CodeLens(new vscode.Range(line, 0, line, 0), {
              title: "Send Request",
              command: "x360.runHttpFile",
              arguments: [document.uri, request.name],
            }));
          }
        }
        return lenses;
      },
    }),
    vscode.commands.registerCommand("x360.runHttpFile", async (uri?: vscode.Uri, name?: string) => {
      if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage("Trust this workspace to send .http requests or run scripts.");
        return;
      }
      const file = uri?.fsPath || vscode.window.activeTextEditor?.document.uri.fsPath;
      if (!file || (!file.endsWith(".http") && !file.endsWith(".rest"))) {
        vscode.window.showErrorMessage("Open a .http or .rest file to send it.");
        return;
      }
      const summary = await runHttpFile(file, {
        cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        scriptsEnabled: vscode.workspace.isTrusted,
      });
      const results = name ? summary.results.filter((item) => item.name === name) : summary.results;
      showRunResults("X360 Rover HTTP", results, results.filter((item) => item.passed).length, results.filter((item) => !item.passed).length);
    }),
    vscode.commands.registerCommand("x360.startMock", async () => {
      if (!vscode.workspace.isTrusted) {
        vscode.window.showWarningMessage("Trust this workspace to start a mock server.");
        return;
      }
      vscode.window.showInformationMessage("Start a mock from the CLI: x360-rover mock <collection|openapi> --port 4010. It binds to 127.0.0.1 unless you pass --host.");
    }),
  );
  void fs;
}

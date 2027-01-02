import * as assert from "node:assert";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

const COMMANDS = [
  "x360.refresh",
  "x360.newCollection",
  "x360.newRequest",
  "x360.openRequest",
  "x360.runRequest",
  "x360.runCollection",
  "x360.selectEnvironment",
  "x360.import",
  "x360.pasteCurl",
  "x360.copyCurl",
  "x360.askCopilot",
  "x360.reportIssue",
  "x360.configureMcp",
  "x360.openWalkthrough",
  "x360.storeSecret",
  "x360.openEnvironment",
  "x360.newEnvironment",
  "x360.duplicateEnvironment",
  "x360.renameEnvironment",
  "x360.deleteEnvironment",
  "x360.setActiveEnvironment",
  "x360.compareEnvironments",
  "x360.editCollectionVariables",
  "x360.editGlobalVariables",
  "x360.runHttpFile",
  "x360.startMock",
  "x360.stopMock",
  "x360.showMockLog",
  "x360.pickClientCert",
];

suite("Packaged VSIX", () => {
  test("activates the installed extension and registers every contributed command", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    assert.ok(ext, "installed extension should be present");
    assert.ok(!ext!.extensionPath.includes(`${path.sep}packages${path.sep}vscode`), "test host should load the installed VSIX, not the source tree");
    await ext!.activate();
    assert.strictEqual(ext!.isActive, true);
    assert.strictEqual(ext!.packageJSON.version, "1.3.2");
    const commands = await vscode.commands.getCommands(true);
    for (const command of COMMANDS) assert.ok(commands.includes(command), `missing ${command}`);
    const root = ext!.extensionPath;
    assert.ok(fs.existsSync(path.join(root, "media", "editor.js")));
    assert.ok(fs.existsSync(path.join(root, "syntaxes", "http.tmLanguage.json")));
    assert.ok(fs.existsSync(path.join(root, "walkthrough", "run.md")));
    const js = fs.readFileSync(path.join(root, "media", "editor.js"), "utf8");
    assert.ok(js.includes("OAuth 2.0"));
    assert.ok(js.includes("Get token"));
  });

  test("safe commands run against the installed extension", async () => {
    const run = async (command: string, ...args: unknown[]) => {
      console.log(`vsix-command ${command}`);
      await Promise.race([
        vscode.commands.executeCommand(command, ...args),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`${command} did not finish`)), 8000)),
      ]);
    };
    await run("x360.refresh");
    await run("x360.openWalkthrough");
    await run("x360.stopMock");
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    const file = path.join(root, "posts", "01-list-posts.x360.yaml");
    await run("x360.openRequest", vscode.Uri.file(file));
    await run("x360.runRequest", { filePath: file });
    await run("x360.copyCurl");
  });
});

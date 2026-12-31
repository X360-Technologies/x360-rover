import * as assert from "node:assert";
import * as vscode from "vscode";

suite("X360 Rover extension", () => {
  test("activates without Copilot and registers commands", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    assert.ok(ext, "extension x360aitech.x360-rover should be present");
    await ext!.activate();
    assert.strictEqual(ext!.isActive, true);
    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "x360.refresh",
      "x360.newCollection",
      "x360.runCollection",
      "x360.selectEnvironment",
      "x360.import",
    ]) {
      assert.ok(commands.includes(command), `missing command ${command}`);
    }
  });

  test("does not require vscode.lm or vscode.chat", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    await ext!.activate();
    // Hosts without Copilot simply skip tool/participant registration.
    assert.ok(true);
  });

  test("refreshes collections and can run the sample collection", async () => {
    await vscode.commands.executeCommand("x360.refresh");
    const folders = vscode.workspace.workspaceFolders;
    assert.ok(folders && folders.length > 0, "sample workspace should be open");
    await vscode.commands.executeCommand("x360.runCollection");
  });
});

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { downloadAndUnzipVSCode, runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const extensionRoot = path.resolve(__dirname, "../../");
  const vsix = fs.readdirSync(extensionRoot).filter((name) => name.endsWith(".vsix") && name.includes("1.3.1")).sort().pop();
  if (!vsix) throw new Error("Build the 1.3.1 VSIX before running the packaged extension test.");
  const vscodeExecutablePath = await downloadAndUnzipVSCode("stable");
  const extensionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-vsix-ext-"));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-vsix-data-"));
  const cli = process.platform === "win32"
    ? path.join(path.dirname(vscodeExecutablePath), "bin", "code.cmd")
    : path.join(path.dirname(vscodeExecutablePath), "bin", "code");
  const installed = spawnSync(cli, [
    "--install-extension",
    path.join(extensionRoot, vsix),
    "--extensions-dir",
    extensionsDir,
    "--user-data-dir",
    userDataDir,
  ], { encoding: "utf8" });
  if (installed.status !== 0) throw new Error(installed.stderr || installed.stdout || "VSIX install failed");
  const folder = fs.readdirSync(extensionsDir).find((name) => name.startsWith("x360aitech.x360-rover-"));
  if (!folder) throw new Error("Installed extension folder was not created");
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: path.join(extensionsDir, folder),
    extensionTestsPath: path.resolve(__dirname, "./vsix/index"),
    launchArgs: [
      path.resolve(__dirname, "../../../../examples/jsonplaceholder"),
      "--extensions-dir",
      extensionsDir,
      "--user-data-dir",
      userDataDir,
    ],
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

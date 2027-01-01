import * as path from "node:path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, "../../");
  const extensionTestsPath = path.resolve(__dirname, "./suite/index");
  await runTests({
    version: process.env.X360_VSCODE_VERSION || undefined,
    extensionDevelopmentPath,
    extensionTestsPath,
    launchArgs: [
      path.resolve(__dirname, "../../../../examples/jsonplaceholder"),
      "--disable-extensions",
    ],
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

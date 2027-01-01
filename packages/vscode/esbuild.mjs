import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const wasmSource = path.join(
  path.dirname(require.resolve("@jitl/quickjs-wasmfile-release-sync")),
  "emscripten-module.wasm",
);

await esbuild.build({
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node20",
  sourcemap: true,
  logLevel: "info",
  banner: {
    js: 'const __importMetaUrl = require("url").pathToFileURL(__filename).href;',
  },
  define: {
    "import.meta.url": "__importMetaUrl",
  },
});

fs.mkdirSync("dist", { recursive: true });
fs.copyFileSync(wasmSource, path.join("dist", "emscripten-module.wasm"));
const asyncWasm = path.join(
  path.dirname(require.resolve("@jitl/quickjs-wasmfile-release-asyncify")),
  "emscripten-module.wasm",
);
fs.copyFileSync(asyncWasm, path.join("dist", "emscripten-module-asyncify.wasm"));

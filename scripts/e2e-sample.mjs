#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = path.join(root, "reports");
fs.mkdirSync(out, { recursive: true });

const result = spawnSync(
  process.execPath,
  [
    path.join(root, "packages/cli/dist/cli.js"),
    "run",
    path.join(root, "examples/jsonplaceholder"),
    "--env",
    "local",
    "--reporter",
    "console",
    "--reporter",
    "junit",
    "--reporter",
    "html",
    "--out",
    out,
  ],
  { stdio: "inherit", env: { ...process.env, API_TOKEN: process.env.API_TOKEN || "demo-token", X360_FORCE_LOCAL: "1" } },
);

if (result.status !== 0) process.exit(result.status ?? 1);
if (!fs.existsSync(path.join(out, "x360-junit.xml"))) throw new Error("missing junit report");
if (!fs.existsSync(path.join(out, "x360-report.html"))) throw new Error("missing html report");
console.log("Sample collection run produced JUnit and HTML reports.");

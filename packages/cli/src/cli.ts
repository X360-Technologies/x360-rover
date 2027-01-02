#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import {
  importBruno,
  importInsomnia,
  importOpenApi,
  importPostmanCollection,
  importPostmanEnvironment,
  readYamlFile,
  requestFromCurl,
  runCollection,
  runWorkflow,
  resolveWorkflowPath,
  saveCollection,
  saveEnvironment,
  saveRequest,
  redactText,
  toCurl,
  writeReports,
  type RequestFile,
} from "@x360ai/rover-core";
import { checkLicense, LICENSE_ENV } from "./license.js";
import {
  createEnvironment,
  listEnvironments,
  readEnvironment,
  setEnvironmentVariable,
  unsetEnvironmentVariable,
} from "@x360ai/rover-core";

function requireCore() {
  return { createEnvironment, listEnvironments, readEnvironment, setEnvironmentVariable, unsetEnvironmentVariable };
}
import { startMcpServer } from "./mcp.js";

const program = new Command();

class CliExit extends Error {
  constructor(public readonly code: number) {
    super(`exit:${code}`);
  }
}

function exit(code: number): never {
  throw new CliExit(code);
}

program
  .name("x360-rover")
  .description("X360 Rover — a rover that explores your APIs and reports back. `x360` is a short alias.")
  .version("1.3.2");

program
  .command("run")
  .description("Run a collection, folder, or request")
  .argument("<collection>", "Collection directory, or a .http/.rest file")
  .option("--env <name>", "Environment name (file in environments/)")
  .option("--env-var <pair>", "Override a variable as KEY=VALUE", collect, [])
  .option("--folder <path>", "Run only requests under this folder")
  .option("--request <name>", "Run a single request by name or relative path")
  .option("--workflow <name>", "Run a workflow by name from the collection")
  .option("--tag <tag>", "Require a tag (repeatable)", collect, [])
  .option("--bail", "Stop on first failure", false)
  .option("--retry <n>", "Retry failed requests", (v) => Number(v), 0)
  .option("--timeout <ms>", "Per-request timeout in milliseconds", (v) => Number(v))
  .option("--delay <ms>", "Delay between requests", (v) => Number(v), 0)
  .option("--parallel <n>", "Parallel workers (chaining is sequential when 1)", (v) => Number(v), 1)
  .option("--reporter <name>", "console, json, junit, html (repeatable)", collect, [])
  .option("--out <dir>", "Report output directory", "reports")
  .option("--dotenv <path>", "Path to a .env file")
  .option("--license <key>", `License key (or ${LICENSE_ENV})`)
  .option("--license-grace", "Allow CI evaluation without a valid key (prints a warning)", false)
  .option("--iteration-data <path>", "CSV or JSON file of iteration rows")
  .option("--insecure", "Disable TLS certificate verification", false)
  .option("--cacert <path>", "Custom CA certificate file")
  .option("--cert <path>", "Client certificate for mTLS")
  .option("--key <path>", "Client private key for mTLS")
  .option("--pfx <path>", "Client certificate PFX or P12 file")
  .option("--passphrase <value>", "PFX passphrase. Prefer X360_CLIENT_CERT_PASSPHRASE; a command-line value can remain in shell history.")
  .option("--proxy <url>", "HTTP(S) proxy URL")
  .option("--noproxy <list>", "Comma-separated NO_PROXY hosts")
  .option("--no-redirect", "Do not follow redirects", false)
  .option("--max-redirects <n>", "Maximum redirects to follow", (v) => Number(v), 10)
  .option("--http2", "Allow HTTP/2 when the server supports it", false)
  .option("--snapshot-update", "Write or refresh response snapshots", false)
  .option("--strict-vars", "Fail when a {{variable}} is missing", false)
  .option("--verbose", "Print request URLs, status codes, and timings", false)
  .option("--debug", "Print redacted request and response details", false)
  .option("--contract <spec>", "Validate requests and responses against an OpenAPI spec")
  .option("--no-history", "Do not write .x360/history.jsonl")
  .option("--ssrf-guard", "Block private network addresses", false)
  .option("--allow-private", "Allow private addresses when the SSRF guard is on", false)
  .action(async (collection: string, opts: Record<string, unknown>) => {
    const license = checkLicense({
      licenseKey: opts.license as string | undefined,
      grace: Boolean(opts.licenseGrace),
    });
    if (!license.ok) {
      console.error(license.reason);
      exit(2);
    }
    if (license.grace && license.reason) {
      console.error(`WARNING: ${license.reason}`);
    } else if (license.payload) {
      console.error(
        `License: ${license.payload.licensee} · plan ${license.payload.plan} · seats ${license.payload.seats}`,
      );
    }

    const envVars = parseEnvVars((opts.envVar as string[]) || []);
    const reporters = ((opts.reporter as string[]) || []).length
      ? (opts.reporter as string[])
      : ["console"];

    try {
      const target = path.resolve(collection);
      const workflowTarget =
        Boolean(opts.workflow) ||
        target.endsWith(".workflow.yaml") ||
        target.endsWith(".workflow.yml") ||
        target.endsWith("x360.workflow.yaml") ||
        (/\.ya?ml$/i.test(target) && fs.existsSync(target) && /^\s*kind:\s*workflow\s*$/m.test(fs.readFileSync(target, "utf8")));
      const summary = target.endsWith(".http") || target.endsWith(".rest")
        ? await (await import("@x360ai/rover-core")).runHttpFile(target, {
            envName: opts.env as string | undefined,
            envVars,
            contractPath: opts.contract as string | undefined,
            dotenvPath: opts.dotenv as string | undefined,
            cwd: process.cwd(),
          })
        : workflowTarget
        ? await runWorkflow({
            workflowPath: resolveWorkflowPath(target, opts.workflow as string | undefined),
            collectionDir: fs.existsSync(target) && fs.statSync(target).isDirectory() ? target : undefined,
            envName: opts.env as string | undefined,
            envVars,
            timeoutMs: opts.timeout as number | undefined,
            dotenvPath: opts.dotenv as string | undefined,
            cwd: process.cwd(),
            http: {
              followRedirects: !opts.noRedirect,
              maxRedirects: Number(opts.maxRedirects || 10),
              http2: Boolean(opts.http2),
              proxyUrl: opts.proxy as string | undefined,
              noProxy: opts.noproxy as string | undefined,
              tls: {
                insecure: Boolean(opts.insecure),
                caFile: opts.cacert as string | undefined,
                certFile: opts.cert as string | undefined,
                keyFile: opts.key as string | undefined,
                pfxFile: opts.pfx as string | undefined,
                passphrase: (opts.passphrase as string | undefined) || process.env.X360_CLIENT_CERT_PASSPHRASE,
              },
              ssrfGuard: Boolean(opts.ssrfGuard),
              allowPrivateNetwork: Boolean(opts.allowPrivate),
            },
          })
        : await runCollection({
        collectionDir: target,
        contractPath: opts.contract as string | undefined,
        envName: opts.env as string | undefined,
        envVars,
        folderFilter: opts.folder as string | undefined,
        requestFilter: opts.request as string | undefined,
        tags: (opts.tag as string[]) || [],
        bail: Boolean(opts.bail),
        retry: Number(opts.retry || 0),
        timeoutMs: opts.timeout as number | undefined,
        delayMs: Number(opts.delay || 0),
        parallel: Number(opts.parallel || 1),
        dotenvPath: opts.dotenv as string | undefined,
        cwd: process.cwd(),
        iterationDataPath: opts.iterationData as string | undefined,
        updateSnapshots: Boolean(opts.snapshotUpdate),
        strictVars: Boolean(opts.strictVars),
        history: opts.history !== false,
        http: {
          followRedirects: !opts.noRedirect,
          maxRedirects: Number(opts.maxRedirects || 10),
          http2: Boolean(opts.http2),
          proxyUrl: opts.proxy as string | undefined,
          noProxy: opts.noproxy as string | undefined,
          tls: {
            insecure: Boolean(opts.insecure),
            caFile: opts.cacert as string | undefined,
            certFile: opts.cert as string | undefined,
            keyFile: opts.key as string | undefined,
            pfxFile: opts.pfx as string | undefined,
            passphrase: (opts.passphrase as string | undefined) || process.env.X360_CLIENT_CERT_PASSPHRASE,
          },
          ssrfGuard: Boolean(opts.ssrfGuard),
          allowPrivateNetwork: Boolean(opts.allowPrivate),
        },
      });

      if (opts.verbose || opts.debug) {
        for (const result of summary.results) {
          console.error(`${result.method} ${result.url} -> ${result.status ?? "ERR"} ${result.timeMs}ms`);
          if (opts.debug && result.timeline) {
            console.error(JSON.stringify(result.timeline, null, 2));
          }
        }
      }
      if (summary.failed > 0) {
        console.error("\nFailed requests:");
        for (const result of summary.results.filter((item) => !item.passed)) {
          const where = result.filePath ? `${result.filePath}${result.line ? `:${result.line}` : ""}` : result.relativePath;
          console.error(`- ${result.name} (${where})`);
          if (result.help) {
            console.error(`  ${result.help.message}`);
            console.error(`  Cause: ${result.help.cause}`);
            console.error(`  Fix: ${result.help.fix}`);
            console.error(`  Docs: ${result.help.docs}`);
          } else if (result.error) {
            console.error(`  ${result.error.split("\n")[0]}`);
          }
        }
      }

      const outDir = path.resolve((opts.out as string) || "reports");
      const written = writeReports(summary, reporters, outDir);
      if (written.consoleText) console.log(written.consoleText);
      for (const file of written.files) console.error(`Wrote ${file}`);
      exit(summary.failed > 0 ? 1 : 0);
    } catch (err) {
      if (err instanceof CliExit) throw err;
      console.error(err instanceof Error ? err.message : String(err));
      exit(1);
    }
  });

program
  .command("init")
  .description("Create a starter collection in a directory")
  .argument("[dir]", "Destination directory", "x360")
  .action((dir: string) => {
    const dest = path.resolve(dir);
    fs.mkdirSync(path.join(dest, "environments"), { recursive: true });
    saveCollection(dest, {
      kind: "collection",
      name: path.basename(dest),
      version: 1,
      baseUrl: "{{baseUrl}}",
    });
    saveEnvironment(dest, {
      kind: "environment",
      name: "local",
      variables: { baseUrl: "https://jsonplaceholder.typicode.com" },
    });
    saveRequest(path.join(dest, "get-posts.x360.yaml"), {
      kind: "request",
      name: "Get posts",
      seq: 1,
      tags: ["smoke"],
      request: { method: "GET", url: "/posts", auth: { type: "none" }, body: { type: "none" } },
      tests: [{ name: "status is 200", expression: "res.status === 200" }],
    });
    console.log(`Created collection at ${dest}`);
  });

program
  .command("import")
  .description("Import Bruno, Postman, Insomnia, or OpenAPI collections")
  .argument("<format>", "bruno | postman | postman-env | insomnia | openapi | curl")
  .argument("<source>", "Source file or directory")
  .argument("<dest>", "Destination collection directory")
  .action((format: string, source: string, dest: string) => {
    const src = path.resolve(source);
    const out = path.resolve(dest);
    if (format === "bruno") importBruno(src, out);
    else if (format === "postman") importPostmanCollection(src, out);
    else if (format === "postman-env") importPostmanEnvironment(src, out);
    else if (format === "openapi") importOpenApi(src, out);
    else if (format === "insomnia") importInsomnia(src, out);
    else if (format === "curl") {
      const text = fs.readFileSync(src, "utf8");
      fs.mkdirSync(out, { recursive: true });
      saveCollection(out, { kind: "collection", name: path.basename(out), version: 1 });
      saveRequest(path.join(out, "imported-curl.x360.yaml"), requestFromCurl(text));
    }
    else {
      console.error(`Unknown import format: ${format}`);
      exit(1);
    }
    console.log(`Imported ${format} into ${out}`);
  });

const envCommand = program.command("env").description("List and edit collection environments");

envCommand
  .command("list")
  .description("List environments in a collection")
  .argument("<collection>", "Collection directory")
  .action((collection: string) => {
    const { listEnvironments } = requireCore();
    for (const env of listEnvironments(path.resolve(collection))) {
      console.log(env.name);
    }
  });

envCommand
  .command("create")
  .description("Create an environment")
  .argument("<collection>", "Collection directory")
  .argument("<name>", "Environment name")
  .action((collection: string, name: string) => {
    const { createEnvironment } = requireCore();
    createEnvironment(path.resolve(collection), name);
    console.log(`Created environment ${name}`);
  });

envCommand
  .command("set")
  .description("Set a variable in an environment")
  .argument("<collection>", "Collection directory")
  .argument("<environment>", "Environment name")
  .argument("<name>", "Variable name")
  .argument("[value]", "Variable value. Omit for a secret placeholder.")
  .option("--secret", "Store only the secret name. The value comes from the OS environment, .env, or --env-var.", false)
  .option("--description <text>", "Variable description", "")
  .action((collection: string, environment: string, name: string, value: string | undefined, opts: { secret?: boolean; description?: string }) => {
    const { setEnvironmentVariable } = requireCore();
    if (!opts.secret && value === undefined) {
      console.error("A value is required unless --secret is set.");
      exit(1);
    }
    setEnvironmentVariable(path.resolve(collection), environment, {
      name,
      value: opts.secret ? undefined : value,
      secret: Boolean(opts.secret),
      description: opts.description || "",
      enabled: true,
    });
    console.log(`Set ${name} in ${environment}`);
  });

envCommand
  .command("unset")
  .description("Remove a variable from an environment")
  .argument("<collection>", "Collection directory")
  .argument("<environment>", "Environment name")
  .argument("<name>", "Variable name")
  .action((collection: string, environment: string, name: string) => {
    const { unsetEnvironmentVariable } = requireCore();
    unsetEnvironmentVariable(path.resolve(collection), environment, name);
    console.log(`Removed ${name} from ${environment}`);
  });

envCommand
  .command("show")
  .description("Show environment variables. Secret values are masked.")
  .argument("<collection>", "Collection directory")
  .argument("<environment>", "Environment name")
  .action((collection: string, environment: string) => {
    const { readEnvironment } = requireCore();
    const env = readEnvironment(path.resolve(collection), environment);
    for (const entry of env.entries || []) {
      const shown = entry.secret ? "***" : entry.value ?? "";
      const flag = entry.enabled === false ? " disabled" : "";
      console.log(`${entry.name}=${shown}${entry.secret ? " (secret)" : ""}${flag}`);
    }
  });

program
  .command("license")
  .description("Show license status for the current environment")
  .option("--license <key>", `License key (or ${LICENSE_ENV})`)
  .action((opts: { license?: string }) => {
    const result = checkLicense({ licenseKey: opts.license });
    console.log(JSON.stringify({ ci: result.ci, ok: result.ok, grace: result.grace, licensee: result.payload?.licensee, reason: result.reason }, null, 2));
    exit(result.ok ? 0 : 2);
  });

program
  .command("snippet")
  .description("Generate a code snippet for a request file")
  .argument("<requestFile>", "Path to a .x360.yaml request")
  .option("--lang <name>", "curl", "curl")
  .action((requestFile: string, opts: { lang: string }) => {
    const data = readYamlFile<RequestFile>(path.resolve(requestFile));
    if (opts.lang !== "curl") {
      console.error("Only curl snippets are supported in v1");
      exit(1);
    }
    console.log(redactText(toCurl(data)));
  });

program
  .command("doctor")
  .description("Check Node, license, environment files, proxy, TLS, and network reachability")
  .argument("[collection]", "Optional collection directory")
  .action(async (collection?: string) => {
    const { runDoctor } = await import("./doctor.js");
    const code = await runDoctor(collection);
    exit(code);
  });

program
  .command("mock")
  .description("Start a local mock server from a collection or OpenAPI spec")
  .argument("<source>", "Collection directory or OpenAPI file")
  .option("--port <n>", "Port", (v) => Number(v), 4010)
  .option("--host <host>", "Bind address", "127.0.0.1")
  .option("--delay <ms>", "Artificial delay", (v) => Number(v), 0)
  .option("--cors", "Send CORS headers", false)
  .action(async (source: string, opts: { port: number; host: string; delay: number; cors?: boolean }) => {
    const core = await import("@x360ai/rover-core");
    const resolved = path.resolve(source);
    const routes = fs.existsSync(path.join(resolved, "x360.collection.yaml"))
      ? core.routesFromCollection(core.loadCollection(resolved))
      : core.routesFromOpenApi(JSON.parse(fs.readFileSync(resolved, "utf8").trim().startsWith("{") ? fs.readFileSync(resolved, "utf8") : JSON.stringify(core.parseYaml(fs.readFileSync(resolved, "utf8")))));
    const mock = await core.startMockServer(routes, { port: opts.port, host: opts.host, delayMs: opts.delay, cors: Boolean(opts.cors) });
    console.log(`Mock listening on ${mock.url}`);
    await new Promise(() => undefined);
  });

program
  .command("mcp")
  .description("Start a stdio MCP server so Cursor and other agents can list, edit, import, and run collections")
  .action(async () => {
    await startMcpServer();
  });

export async function runCli(argv = process.argv): Promise<number> {
  try {
    await program.parseAsync(argv);
    return 0;
  } catch (err) {
    if (err instanceof CliExit) return err.code;
    throw err;
  }
}

const entry = process.argv[1] || "";
if (entry.endsWith("cli.js") || entry.endsWith("cli.ts")) {
  runCli(process.argv)
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}

function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

function parseEnvVars(pairs: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx <= 0) throw new Error(`Invalid --env-var "${pair}", expected KEY=VALUE`);
    out[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return out;
}

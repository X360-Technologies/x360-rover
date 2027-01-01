---
title: Getting started
description: Install X360 Rover in VS Code or Cursor, create a YAML collection, and run it with the x360-rover CLI in about five minutes.
howto:
  name: Run your first X360 Rover collection
  description: Install the CLI, create a starter collection, and run it locally.
  steps:
    - name: Install the CLI
      text: Install @x360ai/rover with npm, or build the CLI from the GitHub repository.
    - name: Create a collection
      text: Run x360-rover init my-api to create YAML files and a local environment.
    - name: Run the collection
      text: Run x360-rover run my-api --env local and read the console report.
---

X360 Rover runs API collections from VS Code, Cursor, the `x360-rover` CLI, and CI. This page gets a first request running in about five minutes.

## Install

### VS Code

1. Open the [Visual Studio Marketplace listing](https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover) for `x360aitech.x360-rover`.
2. Install **X360 Rover**.
3. Open a folder that contains `x360.collection.yaml`.
4. Use the **X360 Rover** activity bar view to open requests, switch environments, and run collections.

From a clone of the repository you can also package a VSIX:

```bash
npm install
npm run package:vsix
```

Then use **Extensions: Install from VSIX…** and select `packages/vscode/x360-rover-1.2.1.vsix`.

### Cursor

Cursor can install a `.vsix` directly: Command Palette → **Extensions: Install from VSIX…**.

Cursor’s marketplace mirrors Open VSX. After the `x360aitech` namespace is published, search can lag by a few hours. The extension uses stable VS Code APIs (`engines.vscode` is `^1.96.0`).

Cursor’s agent can also drive collections without Copilot:

1. Author `*.x360.yaml` files (JSON schemas ship with the extension).
2. Run `x360-rover run <collection> --env local`.
3. Optionally start MCP: `x360-rover mcp`. See [Copilot, Cursor, and MCP](/guides/assistants/).

### CLI

```bash
npm install -g @x360ai/rover
x360-rover --version
# x360 is a short alias
x360 --version
```

Until the npm package is published, build from the repository:

```bash
git clone https://github.com/X360-Technologies/x360-rover.git
cd x360-rover
npm install
npm run build
node packages/cli/dist/cli.js --help
```

`npx @x360ai/rover` works after the package is published.

### Docker

```bash
docker build -t x360ai/rover .
docker run --rm x360ai/rover --version
```

See [Docker](/ci/docker/).

## Five-minute quickstart

```bash
x360-rover init my-api
x360-rover run my-api --env local --reporter console
```

`init` writes:

```
my-api/
  x360.collection.yaml
  environments/local.yaml
  get-posts.x360.yaml
```

The sample request calls `https://jsonplaceholder.typicode.com`. To try the repository sample instead:

```bash
node packages/cli/dist/cli.js run examples/jsonplaceholder --env local --reporter console --reporter junit --reporter html --out reports
```

## Secrets in the first run

Reference a secret as `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}`. Put local values in a gitignored `.env` file. Environment YAML stores secret **names** only.

```bash
x360-rover run my-api --env local --dotenv .env --env-var API_TOKEN="$API_TOKEN"
```

## Next steps

- [Collections](/guides/collections/)
- [Environments and secrets](/guides/environments-secrets/)
- [CI/CD overview](/ci/overview/)
- [CLI reference](/cli/)

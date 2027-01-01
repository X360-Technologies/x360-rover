# X360 Rover

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/x360aitech.x360-rover?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover)
[![Docs](https://img.shields.io/badge/docs-GitHub-0e7490)](docs/README.md)
[![Product page](https://img.shields.io/badge/product-x360aitech.com%2Frover-0e7490)](https://x360aitech.com/rover)
[![License](https://img.shields.io/badge/license-Source--Available%201.0-blue)](LICENSE)

A rover that explores your APIs and reports back. Local-first API testing for VS Code, Cursor, and CI/CD. Collections are plain YAML files in your own repository. The `x360-rover` CLI (`x360` alias) is the first-class runner for pipelines.

**Product page:** [https://x360aitech.com/rover](https://x360aitech.com/rover)

**Install:** [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=x360aitech.x360-rover) · [Getting started](docs/getting-started.md) · CLI package `@x360ai/rover` · Docker image `x360ai/rover`

## Featured: gRPC testing in VS Code and Cursor

X360 Rover tests gRPC services from the VS Code and Cursor editor and from the `x360-rover` CLI. A request is a YAML file in the collection, so the same call can run locally and in CI/CD.

![gRPC call log](packages/vscode/media/screenshots/grpc-editor.png)

Supported:

- Unary, server streaming, client streaming, and bidirectional streaming
- Service discovery from server reflection or a `.proto` file
- Metadata auth, including bearer tokens sent as gRPC metadata
- Deadlines from the request timeout
- TLS with `grpcs://`, and mutual TLS with a client certificate and key
- Assertions on the recorded status and response body. A successful call is recorded as status `200`. A gRPC error fails the request.
- The same collection from `x360-rover run` in CI/CD, with JUnit and HTML reports

This example validates against `packages/core/schemas/request.schema.json`:

```yaml
kind: request
name: Say hello
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  headers:
    - name: authorization
      value: "Bearer {{process.env.GRPC_TOKEN}}"
  timeoutMs: 5000
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Say
    message: '{"text":"hello"}'
    streaming: unary
    useReflection: false
tests:
  - name: call succeeded
    expression: res.status === 200
  - name: echo text
    expression: res.body.text === "echo:hello"
```

Guide: [gRPC testing](docs/guides/grpc.md). Product page: [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

## Documentation

Read the docs on GitHub, starting at [docs/README.md](docs/README.md).

- [Getting started](docs/getting-started.md)
- [Collections](docs/guides/collections.md)
- [Environments and secrets](docs/guides/environments-secrets.md)
- [HTTP files](docs/guides/http-files.md)
- [Authentication](docs/guides/auth.md)
- [gRPC testing](docs/guides/grpc.md)
- [CI/CD](docs/ci/overview.md)
- [CLI reference](docs/cli.md)
- [YAML reference](docs/reference/yaml.md)
- [Security](docs/security.md)
- [FAQ](docs/faq.md)
- [Licensing](docs/licensing.md)
- [Changelog](docs/changelog.md)

Publisher: **X360 AI Tech** · X360 Technologies Limited · [https://x360aitech.com](https://x360aitech.com). Marketplace publisher id: `x360aitech`.

Always display the product as **X360 Rover**. Do not shorten the public name to "Rover": Apollo GraphQL ships a well-known `rover` CLI, and Open VSX already lists `byterover.rover`. The canonical name lives in `packages/core/src/brand.ts`.

## Why this exists

Bruno is awkward to drive from the command line and to feed secrets at run time. X360 Rover keeps collections git-friendly and makes CLI / CI execution first-class.

## Quick start

```bash
npm install
npm run build
node packages/cli/dist/cli.js run examples/jsonplaceholder --env local --reporter console --reporter junit --reporter html --out reports
```

`npx x360-rover` works after the CLI is published. From a clone, run the built file above.

Sample requests call [JSONPlaceholder](https://jsonplaceholder.typicode.com). Copy `.env.example` to `.env` if you want to demonstrate secret interpolation.

## VS Code

1. Build the extension: `npm run package:vsix`
2. Install `packages/vscode/x360-rover-1.2.2.vsix` with **Extensions: Install from VSIX…**
3. Open a folder that contains `x360.collection.yaml`
4. Use the **X360 Rover** activity bar view to open requests, switch environments, and run collections

The request editor supports method, URL, params, headers, auth (bearer, basic, digest, API key, OAuth2), body (JSON, form, multipart, raw, GraphQL), scripts, tests, and extracts. Choose WebSocket, SSE, or gRPC in the protocol selector. WebSocket shows a message log, SSE shows the event stream, and gRPC loads services and methods from a proto file or server reflection. See [docs/file-format.md](docs/file-format.md).

Ask Copilot opens chat with a redacted prompt. In VS Code it uses `workbench.action.chat.open`. In Cursor it uses `cursor.startComposerPrompt` when that command exists. Otherwise it copies the prompt and opens chat, or copies the prompt if no chat command is available.

![Collections tree and request editor](packages/vscode/media/screenshots/tree-and-editor.png)

![Request response viewer](packages/vscode/media/screenshots/request-response.png)

![Collection run results](packages/vscode/media/screenshots/collection-results.png)

![WebSocket message log](packages/vscode/media/screenshots/websocket-editor.png)

![SSE event stream](packages/vscode/media/screenshots/sse-editor.png)

![gRPC call log](packages/vscode/media/screenshots/grpc-editor.png)

![Environment editor in the dark theme](packages/vscode/media/screenshots/environment-editor-dark.png)

![Environment editor in the light theme](packages/vscode/media/screenshots/environment-editor-light.png)

![Environment editor in the high contrast theme](packages/vscode/media/screenshots/environment-editor-hc.png)

![Compare environments in the dark theme](packages/vscode/media/screenshots/environment-compare-dark.png)

![Compare environments in the light theme](packages/vscode/media/screenshots/environment-compare-light.png)

![Compare environments in the high contrast theme](packages/vscode/media/screenshots/environment-compare-hc.png)

![Auth tab in the dark theme](packages/vscode/media/screenshots/auth-dark.png)

![Auth tab in the light theme](packages/vscode/media/screenshots/auth-light.png)

![Auth tab in the high contrast theme](packages/vscode/media/screenshots/auth-hc.png)

![HTTP file with Send Request in the dark theme](packages/vscode/media/screenshots/http-dark.png)

![HTTP file highlighting in the light theme](packages/vscode/media/screenshots/http-light.png)

![HTTP file highlighting in the high contrast theme](packages/vscode/media/screenshots/http-hc.png)

![Mocks sidebar and request log in the dark theme](packages/vscode/media/screenshots/mocks-dark.png)

![Mock request log in the light theme](packages/vscode/media/screenshots/mocks-light.png)

![Mock request log in the high contrast theme](packages/vscode/media/screenshots/mocks-hc.png)

![Contract diagnostics in the Problems panel in the dark theme](packages/vscode/media/screenshots/contract-dark.png)

![Contract diagnostics in the light theme](packages/vscode/media/screenshots/contract-light.png)

![Contract diagnostics in the high contrast theme](packages/vscode/media/screenshots/contract-hc.png)

## Cursor, Windsurf, and VSCodium

Cursor installs extensions from Open VSX and can also install a `.vsix` directly.

- **Install from VSIX:** Command Palette → **Extensions: Install from VSIX…** → select the packaged file
- **Open VSX:** publish with `npx ovsx publish <file.vsix> -p $OVSX_PAT` after creating the `x360aitech` namespace. Cursor’s marketplace mirrors Open VSX, so search can lag by a few hours
- `engines.vscode` is `^1.96.0`. Current Cursor (3.36.x as of December 2026) reports VS Code API 1.151, which is above that floor. Older Cursor builds that shipped VS Code 1.105 also satisfy `^1.96.0`

The extension uses only stable VS Code APIs. Copilot language-model tools and the `@x360` chat participant activate only when `vscode.lm` / `vscode.chat` exist. In Cursor those APIs are typically absent, so the tree, editor, and runner still work and nothing throws.

Cursor’s agent can drive the product without Copilot:

1. Author `*.x360.yaml` files directly (JSON schemas are included)
2. Run `x360-rover run <collection> --env local` (`x360` is a short alias)
3. Optionally start the MCP server: `x360-rover mcp`

Example Cursor MCP config:

```json
{
  "mcpServers": {
    "x360": {
      "command": "npx",
      "args": ["--yes", "--package", "@x360ai/rover", "x360-rover", "mcp"]
    }
  }
}
```

Until the CLI is published, point `command` at `node` and `args` at `packages/cli/dist/cli.js mcp`.

## Using with GitHub Copilot

When GitHub Copilot is installed in VS Code, the extension contributes:

- Language model tools for agent mode: list collections/requests, create or update a request, run a request or collection, import Bruno / Postman / OpenAPI
- Chat participant `@x360` for questions about collections, generating a request from curl, and explaining failures. The participant stays `@x360` rather than `@rover` to avoid colliding with other Rover products in the editor.

These features are optional. The extension loads and runs collections when Copilot is not installed.

Copilot can also edit the YAML files directly. See [docs/file-format.md](docs/file-format.md) and the JSON schemas in `packages/core/schemas/`.

## CLI

```bash
x360-rover run <collection-dir> --env ci
x360-rover run <collection-dir> --folder posts --tag smoke
x360-rover run <collection-dir> --request "List posts"
x360-rover run <collection-dir> --env-var baseUrl=https://jsonplaceholder.typicode.com
x360-rover import bruno ./bruno-collection ./imported
x360-rover import postman ./collection.json ./imported
x360-rover import openapi ./openapi.yaml ./imported
x360-rover mcp
# x360 is a short alias for x360-rover
```

Useful flags: `--bail`, `--retry`, `--timeout`, `--delay`, `--parallel`, `--reporter console|json|junit|html`, `--out reports`, `--dotenv .env`.

Exit code is `1` when a request or assertion fails and `2` when a CI license check fails.

## Secrets

- Reference OS environment variables as `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}`
- Put local secrets in a gitignored `.env` file
- Environment YAML files store secret **names** only, never values
- Secret values are masked in console, JSON, JUnit, and HTML output

## CI examples

Commercial CI/CD use requires a license key. Set `X360_LICENSE_KEY`. For a short evaluation, set `X360_LICENSE_GRACE=eval` (prints a warning and continues).

### GitHub Actions

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 20
- run: npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
    API_TOKEN: ${{ secrets.API_TOKEN }}
```

### Azure DevOps

```yaml
- script: npx @x360ai/rover run ./api --env ci --reporter junit --out reports
  env:
    X360_LICENSE_KEY: $(X360_LICENSE_KEY)
    API_TOKEN: $(API_TOKEN)
```

### GitLab CI

```yaml
api-tests:
  image: node:20
  script:
    - npx @x360ai/rover run ./api --env ci --reporter junit --out reports
  variables:
    X360_LICENSE_KEY: $X360_LICENSE_KEY
```

### Jenkins

```groovy
withEnv(["X360_LICENSE_KEY=${X360_LICENSE_KEY}", "API_TOKEN=${API_TOKEN}"]) {
  sh 'npx @x360ai/rover run ./api --env ci --reporter junit --out reports'
}
```

### Docker

```bash
docker build -t x360ai/rover .
docker run --rm -v "$PWD:/work" -w /work -e X360_LICENSE_KEY -e CI=true x360ai/rover run examples/jsonplaceholder --env ci
```

## Tester features

- Data-driven runs from CSV or JSON: `x360-rover run ./api --iteration-data rows.csv`
- JSON Schema assertions and response snapshots (`tests[].schema`, `tests[].snapshot`)
- Request history in `.x360/history.jsonl`
- Code snippets: `x360-rover snippet ./api/get-user.x360.yaml`
- cURL import: `x360-rover import curl ./request.curl ./api`
- TLS controls: `--insecure`, `--cacert`, `--cert`, `--key`
- Proxies: `--proxy` or `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`

## Troubleshooting

Start with `x360-rover doctor`. Failed runs print the file, the cause, and the fix. The error catalog is in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md). Public API results are in [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## File format

See [docs/file-format.md](docs/file-format.md). One request per `*.x360.yaml` file, folders as directories, environments without secret values.

## Import

See [docs/import.md](docs/import.md). Supported sources: Bruno `.bru`, Postman collection v2.1 and environments, OpenAPI/Swagger 3.x and 2.0.

## Licensing

This repository is **source-available**, not OSI open source. See [LICENSE](LICENSE).

Choice:

- MIT/Apache would allow unpaid commercial CI use, which does not match the product model
- AGPL (used by some Hyperbrowser components) is OSI open source and allows commercial use, but copyleft is a poor fit for teams embedding a test runner in private pipelines
- Elastic License 2.0 and FSL restrict hosted/competing use, but they do not by themselves require a paid CI license
- A custom fair-source license keeps the source public, keeps local developer use free, and requires a commercial license for CI/CD and hosted use

**This license needs legal review.**

Local runs never need a key. CI detection looks for common variables such as `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `TF_BUILD`, `JENKINS_URL`, and `BITBUCKET_BUILD_NUMBER`. Keys are Ed25519-signed tokens verified offline with an embedded public key. Generate keys with `tools/license/` (not shipped in the npm package).

## Publishing (do not publish from this task)

- VS Code Marketplace: `npx vsce publish` from `packages/vscode` as publisher `x360aitech` (extension id `x360aitech.x360-rover`)
- Open VSX: `npx ovsx publish packages/vscode/*.vsix -p $OVSX_PAT`
- npm: `@x360ai/rover-core` and `@x360ai/rover` (binaries `x360-rover` and `x360`)
- Docker: `x360ai/rover`

## Monorepo

- `packages/core` — engine
- `packages/cli` — `x360-rover` runner (`x360` alias) and MCP server
- `packages/vscode` — editor extension
- `examples/jsonplaceholder` — sample collection
- `tools/license` — key generation and signing

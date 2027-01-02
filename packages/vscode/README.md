# X360 Rover

Local-first API testing for VS Code, Cursor, and CI/CD, including gRPC. Collections are plain YAML files in your own repository. The `x360-rover` CLI (`x360` alias) runs the same collections in pipelines.

X360 Rover is source-available. Local developer use is free. Commercial CI/CD use and offering it as a hosted or managed service require a commercial license.

**Featured: gRPC testing in VS Code and Cursor.** Unary and streaming calls, reflection or a `.proto` file, metadata auth, deadlines, and TLS. Since 1.2.4, tests can assert real gRPC status codes and names such as `OK`, `NOT_FOUND`, and `UNAUTHENTICATED`, and the Auth tab can set a client certificate, client key, PFX, passphrase, and custom CA. Guide: [docs/guides/grpc.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/guides/grpc.md). Product page: [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

**Docs:** [Documentation](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/README.md) · [Install](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/getting-started.md) · [Product page](https://x360aitech.com/rover) · [CI/CD](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/ci/overview.md) · [Security](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/security.md)

Publisher: **X360 AI Tech** · X360 Technologies Limited · [https://x360aitech.com](https://x360aitech.com).

## Install

1. Install **X360 Rover** from the VS Code Marketplace, or install a VSIX with **Extensions: Install from VSIX…**
2. Open a folder that contains `x360.collection.yaml`
3. Use the **X360 Rover** activity bar to open requests, switch environments, and run collections

The Workflows view runs ordered request steps and shows status, duration, and masked extracted values. The request editor supports HTTP, WebSocket, SSE, and gRPC. WebSocket shows a message log, SSE shows the event stream, and gRPC loads services and methods from a proto file or server reflection. The response panel shows the gRPC status name, code, message, and trailers. The Auth tab can pick a client certificate, key, custom CA, and PFX. The passphrase is stored as a secret and is not written to YAML.

![Collections tree and request editor](media/screenshots/tree-and-editor.png)

![Request response viewer](media/screenshots/request-response.png)

![Collection run results](media/screenshots/collection-results.png)

![WebSocket message log](media/screenshots/websocket-editor.png)

![SSE event stream](media/screenshots/sse-editor.png)

![gRPC call log](media/screenshots/grpc-editor.png)

## Cursor

Cursor can install a `.vsix` directly: Command Palette → **Extensions: Install from VSIX…**.

The extension uses stable VS Code APIs. The tree, editor, and runner work in Cursor. Copilot language-model tools activate only when those VS Code APIs exist.

Cursor’s agent can:

1. Edit `*.x360.yaml` files
2. Run `x360-rover run <collection> --env local`
3. Start the MCP server with `x360-rover mcp`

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

## GitHub Copilot

When GitHub Copilot is installed in VS Code, the extension contributes:

- Language model tools for agent mode: list collections and requests, create or update a request, run a request, collection, or workflow, and import Bruno, Postman, or OpenAPI
- Chat participant `@x360` for questions about collections, generating a request from curl, and explaining failures

These features are optional. The extension loads and runs collections when Copilot is not installed.

## CLI

```bash
x360-rover run <collection-dir> --env ci
x360-rover run <collection-dir> --folder posts --tag smoke
x360-rover run <collection-dir> --request "List posts"
x360-rover run ./collection/x360.workflow.yaml --env ci
x360-rover import bruno ./bruno-collection ./imported
x360-rover import postman ./collection.json ./imported
x360-rover import openapi ./openapi.yaml ./imported
x360-rover mcp
```

`x360` is a short alias for `x360-rover`.

## Secrets

- Reference OS environment variables as `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}`
- Put local secrets in a gitignored `.env` file
- Environment YAML files store secret names only, never values
- Secret values are masked in console, JSON, JUnit, and HTML output

## CI

Commercial CI/CD use requires `X360_LICENSE_KEY`. Local runs do not need a key. For a commercial-pipeline evaluation of no more than 30 days, set `X360_LICENSE_GRACE=eval`.

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 20
- run: npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
    API_TOKEN: ${{ secrets.API_TOKEN }}
```

## Import

Supported sources: Bruno `.bru`, Postman collection v2.1 and environments, and OpenAPI/Swagger 3.x and 2.0. See [the import guide](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/import.md).

## Licensing

X360 Rover is source-available. Local developer use is free. Commercial CI/CD use and offering it as a hosted or managed service require a commercial license. See [LICENSE](https://github.com/X360-Technologies/x360-rover/blob/develop/LICENSE) and [licensing](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/licensing.md).

## Privacy

X360 Rover runs on your machine and sends no telemetry to X360 AI Tech. It sends requests to the APIs and authentication servers you configure. If you use GitHub Copilot, Cursor or an MCP host, those optional integrations may share collection details and redacted results with that assistant provider. See [PRIVACY.md](https://github.com/X360-Technologies/x360-rover/blob/develop/PRIVACY.md) and the [X360 AI privacy policy](https://x360aitech.com/privacy).

X360 Rover is an independent product of X360 Technologies Limited. Microsoft, Visual Studio, Visual Studio Code and GitHub are trademarks of the Microsoft group of companies. Other product names, including Cursor, Postman, Bruno, Insomnia, gRPC and GraphQL, are trademarks of their respective owners and are used only to describe compatibility or alternatives. X360 Technologies Limited is not affiliated with or endorsed by their owners.

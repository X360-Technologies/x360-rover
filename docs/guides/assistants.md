# Copilot, Cursor, and MCP

## Contents

- [GitHub Copilot in VS Code](#github-copilot-in-vs-code)
- [Cursor](#cursor)
- [MCP tools](#mcp-tools)
- [What tools can see](#what-tools-can-see)
- [Confirmation and trust](#confirmation-and-trust)
- [Related](#related)


X360 Rover works with GitHub Copilot, Cursor, and MCP hosts. The assistant is a helper. It is not trusted with secrets, and it does not send traffic or write files without confirmation.

## GitHub Copilot in VS Code

When Copilot is installed, the extension contributes:

- Chat participant `@x360` for questions about collections, generating a request from curl, and explaining failures. The participant stays `@x360` rather than `@rover` to avoid colliding with other Rover products.
- Commands `/fromCurl`, `/fromOpenApi`, and `/explain`.
- Language-model tools: list collections and requests, create or update a request, run a request or collection, import Bruno / Postman / OpenAPI, and manage environments.
- **Ask Copilot**, which opens chat with a redacted prompt.

These features are optional. The extension loads and runs collections when Copilot is not installed. Copilot tools activate only when `vscode.lm` and `vscode.chat` exist.

## Cursor

In Cursor those Copilot APIs are typically absent, so the tree, editor, and runner still work. Cursor’s agent can author YAML, run the CLI, and use MCP.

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

Ask Copilot in Cursor uses `cursor.startComposerPrompt` when that command exists. Otherwise it copies the prompt and opens chat.

## MCP tools

`x360-rover mcp` starts a stdio MCP server. Tools include:

- `list_collections`, `list_requests`
- `upsert_request` (writes a file)
- `run_collection` (sends network requests)
- `import_collection`
- `list_environments`, `create_environment`, `update_environment_variable`
- `request_from_curl`

## What tools can see

Tools may return collection and request names, methods and URLs as written, environment names and variable names, pass or fail, status codes, and assertion messages.

Tools do not return secret values, Authorization or cookie values, OAuth tokens, or response bodies. Environment tools return secret names with the value masked.

## Confirmation and trust

Run, write, and import tools ask the user to confirm. If the workspace is not trusted, tools that would send requests, run scripts, run `.http` files, or start mocks fail with a message to trust the workspace.

MCP and language-model runs enable the SSRF guard. Loopback stays available for local APIs.

## Related

- [API testing in Cursor](../answers/api-testing-in-cursor.md)
- [Security](../security.md)
- [Repository notes on AI assistants](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/AI_ASSISTANTS.md)

---

[Docs home](../README.md) · Previous: [Import collections](import.md) · Next: [CI/CD overview](../ci/overview.md)

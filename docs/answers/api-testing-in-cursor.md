# API testing in Cursor

**Use X360 Rover in Cursor to send API requests from YAML collections or `.http` files.** Install the VSIX, open a collection folder, and run requests from the X360 Rover activity bar. gRPC calls show the real status name, and the Auth tab can select a client certificate for HTTP and gRPC.

Cursor installs extensions from Open VSX and can install a `.vsix` directly. Copilot language-model tools activate only when those VS Code APIs exist. In Cursor they are typically absent; the tree, editor, and runner still work.

Cursor’s agent can:

1. Edit `*.x360.yaml` files
2. Run `x360-rover run <collection> --env local`
3. Call MCP tools from `x360-rover mcp`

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

See [Getting started](../getting-started.md#cursor) and [Copilot, Cursor, and MCP](../guides/assistants.md).

---

[Docs home](../README.md) · Previous: [Run Postman collections in CI](run-postman-collections-in-ci.md) · Next: [API collections in git](git-api-collections.md)

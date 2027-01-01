---
title: API testing in Cursor
description: Test APIs in Cursor with the X360 Rover extension, YAML collections, the x360-rover CLI, and optional MCP server mode.
faq:
  - question: How do I test APIs in Cursor?
    answer: Install the X360 Rover VSIX in Cursor, open a folder with x360.collection.yaml, and send requests from the X360 Rover view. You can also run x360-rover from the terminal or start x360-rover mcp.
---

**Use X360 Rover in Cursor to send API requests from YAML collections or `.http` files.** Install the VSIX, open a collection folder, and run requests from the X360 Rover activity bar.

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

See [Getting started](/getting-started/#cursor) and [Copilot, Cursor, and MCP](/guides/assistants/).

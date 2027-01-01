[Docs home](README.md)

# Architecture

X360 Rover is a local engine with adapters for the CLI, the editor, and agent tools.

```mermaid
flowchart LR
  CLI[CLI and MCP] --> Core[Core engine]
  Editor[VS Code extension] --> Core
  Core --> Files[YAML collections]
  Core --> Http[HTTP adapter]
  Core --> Sandbox[QuickJS scripts]
  Core --> Reports[Reporters]
```

## Ports and adapters

The core owns collection loading, environment files, variable resolution, request execution, assertions, and redaction. Variable precedence is runtime, request, folder, environment, collection, global, then `process.env`. The CLI, MCP server, and editor call that engine. They do not reimplement HTTP or YAML rules.

## Strategies and plugins

Auth types, body types, importers, and reporters are separate strategies. `PluginRegistry` records importers, reporters, and protocols. HTTP, WebSocket, Server-Sent Events, and gRPC are supported. gRPC covers unary, server streaming, client streaming, and bidirectional streaming, using a proto file or server reflection.

## Request pipeline

A request moves through script, prepare, send, assert, extract, and redact steps. `runPipeline` is the shared middleware runner for that sequence.

## Errors

`RoverError` carries a stable code. `explainError` adds the cause, the fix, and a link into `docs/TROUBLESHOOTING.md`.

## Scripts

Scripts run in QuickJS with a memory limit, a stack limit, and a time limit. The allow-list is `req`, `res`, `x360`, `console`, `test`, and `expect`.

## Tests

Core tests inject a local mock server. The HTTP client accepts TLS, proxy, redirect, SSRF, and cancellation options so tests do not need the public internet.

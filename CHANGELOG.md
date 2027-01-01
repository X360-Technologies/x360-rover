# Changelog

## 1.0.0

- Public repository: https://github.com/X360-Technologies/x360-rover
- Package and extension versions set to 1.0.0.
- Marketplace README links point at the public repository.

## 0.1.0

- CI license verification trusts only the production key `x360-prod-2027`.
- Request editor views for WebSocket, Server-Sent Events, and gRPC, including proto or reflection loading and a JSON message template.
- The packaged extension now loads the QuickJS WebAssembly module, so scripts and assertions run inside VS Code.
- gRPC unary, server streaming, client streaming, and bidirectional streaming.
- WebSocket, SSE, split request timings, and OAuth2 password, authorization-code PKCE, and refresh.
- Real-world collections, troubleshooting output, QuickJS scripts, secret redaction, and editor UX updates.


## 0.1.0 — 2026-12-31

- First publishable build of X360 Rover, published by X360 AI Tech (X360 Technologies Limited).
- VS Code / Cursor extension with collection tree, request editor, environments, and collection runner.
- `x360-rover` CLI (`x360` alias) with reporters, secrets masking, data-driven runs, TLS/proxy flags, and MCP server mode.
- Shared engine, YAML file format, importers, and CI license gate.
- Optional GitHub Copilot tools and `@x360` chat participant, feature-detected so Cursor and VSCodium keep working.

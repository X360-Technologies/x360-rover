# Changelog

## Contents

- [1.3.2](#132)
- [1.3.1](#131)
- [1.3.0](#130)
- [1.2.4](#124)
- [1.2.3](#123)
- [1.2.2](#122)
- [1.2.1](#121)
- [1.2.0](#120)
- [1.1.0](#110)
- [1.0.x and 0.1.0](#10x-and-010)


This page summarizes the repository [CHANGELOG.md](https://github.com/X360-Technologies/x360-rover/blob/develop/CHANGELOG.md). Current documented version: **1.3.2**.

## 1.3.2

- Finalized the X360 Rover Source-Available License v1.0 (effective January 2, 2027): removed the draft review note, added definitions, license-key, contribution, termination and cure, export, and general terms, and updated the liability terms. The permitted free uses and the commercial CI/CD and hosted-service requirements are unchanged. Versions received earlier remain under the license they were provided under.
- packages/core now ships the same LICENSE as the other packages.

## 1.3.1

- 1.3.1: Adds license clarifications (commercial CI/CD definition, evaluation period, governing law), privacy and trademark notices, and third-party license notices. No functional changes.

## 1.3.0

- Workflows run ordered steps with extract, conditions, polling, loops, setup, and teardown.
- The CLI, Workflows view, MCP, and `@x360` chat can run a workflow.

## 1.2.4

- gRPC responses store the real status code, status name, message, and trailers. A successful call stays at HTTP status 200.
- YAML tests and `pm`/`bru` scripts can assert a gRPC status name or numeric code.
- The editor can pick a client certificate, private key, custom CA, and PFX. The passphrase is stored as a secret.

## 1.2.3

- The root README and the Marketplace README no longer include internal notes or criticism of other tools.
- Documentation lives in `docs/` and is read on GitHub.

## 1.2.2

- AWS SigV4 signs a canonical query string, so keys are sorted and spaces are encoded as `%20`.
- Variable interpolation keeps a literal brace that sits immediately before `{{name}}`.
- CI verifies MinIO SigV4, Azurite SharedKey and SAS, and mock OIDC grants, and runs the extension suite on VS Code Insiders.

## 1.2.1

- Contract checks follow chained `$ref` schemas, stop on `$ref` cycles, and enforce `anyOf`, exclusive `oneOf`, string formats, and discriminators.
- `.http` request lines keep spaces in the URL and ignore a trailing HTTP version.
- Swagger 2, Postman v2, Insomnia v5, and Bruno `collection.bru` imports handle more real-world files.
- gRPC supports `grpcs://` TLS and request deadlines.
- Mock servers and the OAuth callback listener close idle connections immediately.

## 1.2.0

- Run REST Client and JetBrains `.http` / `.rest` files.
- Postman `pm.*` and Bruno `bru.*` scripts run in the QuickJS sandbox.
- Local mock servers from a collection or OpenAPI spec.
- `--contract` validates responses against an OpenAPI spec.
- Expanded auth types. See [Auth](guides/auth.md).
- Insomnia v4/v5 import.

## 1.1.0

- Environment manager, compare view, and `x360-rover env` commands.
- Secret values stay in SecretStorage or the process environment.

## 1.0.x and 0.1.0

- Public repository, CLI reporters, WebSocket, SSE, gRPC, Copilot tools, and the CI license gate.

Read the full changelog in the repository for the complete list.

---

[Docs home](README.md) · Previous: [Licensing](licensing.md)

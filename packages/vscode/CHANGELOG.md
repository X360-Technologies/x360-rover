# Changelog

## 1.3.2

- Finalized the X360 Rover Source-Available License v1.0 (effective January 2, 2027): removed the draft review note, added definitions, license-key, contribution, termination and cure, export, and general terms, and updated the liability terms. The permitted free uses and the commercial CI/CD and hosted-service requirements are unchanged. Versions received earlier remain under the license they were provided under.
- packages/core now ships the same LICENSE as the other packages.

## 1.3.1

- 1.3.1: Adds license clarifications (commercial CI/CD definition, evaluation period, governing law), privacy and trademark notices, and third-party license notices. No functional changes.

## 1.3.0

- The Workflows view lists workflow files and runs them.
- A workflow run shows each step, its status, duration, and masked extracted values.

## 1.2.4

- The request editor shows the gRPC status name, code, message, and trailers.
- Auth and TLS settings can pick a client certificate, key, custom CA, and PFX. The passphrase is stored in SecretStorage.

## 1.2.3

- The Marketplace README no longer includes internal naming notes, publishing instructions, license-review notes, or criticism of other tools.

## 1.2.2

- The extension test suite also runs on VS Code Insiders.

## 1.2.1

- Contract diagnostics follow chained `$ref` schemas and check `anyOf`, `oneOf`, formats, and discriminators.
- `.http` files keep spaces in request URLs.
- Header values that HTTP cannot send show a clear error.

## 1.2.0

- Send `.http` and `.rest` files from CodeLens.
- Auth tab lists the 1.2 authentication types.
- Mock server command points at `x360-rover mock`.
- Restricted Mode blocks `.http` runs and mock servers. Assistant tools confirm before sending requests or writing files.
- `.http` highlighting, Mocks view, client certificate picker, and contract diagnostics with Ask Copilot to fix.

## 1.1.0

- Environments view with New, Duplicate, Rename, Delete, and Set Active.
- Environment editor, compare view, secret masking, and variable hover with scope.
- Active environment is saved per workspace, including a No environment choice.

## 1.0.1

- CI license wiring, secret-safe CLI output, Digest SHA-256 support, and dependency upgrades from the 1.0.1 patch.
- Marketplace README image links resolve from `packages/vscode` on the public repository.

## 1.0.0

- First public release of X360 Rover.
- VS Code and Cursor extension with collection tree, request editor, environments, and collection runner.
- WebSocket, Server-Sent Events, and gRPC request editors.
- Ask Copilot and Cursor chat integration, with secrets redacted from assistant context.
- CI license verification trusts only the production key `x360-prod-2027`.

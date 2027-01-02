# Changelog

## 1.3.2

- Finalized the X360 Rover Source-Available License v1.0 (effective January 2, 2027): removed the draft review note, added definitions, license-key, contribution, termination and cure, export, and general terms, and updated the liability terms. The permitted free uses and the commercial CI/CD and hosted-service requirements are unchanged. Versions received earlier remain under the license they were provided under.
- packages/core now ships the same LICENSE as the other packages.

## 1.3.1

- 1.3.1: Adds license clarifications (commercial CI/CD definition, evaluation period, governing law), privacy and trademark notices, and third-party license notices. No functional changes.

## 1.3.0

- Workflows are YAML files with ordered steps, setup, and teardown. A step can reference a request or include an inline request, with per-step variables.
- Extracted values pass to later steps. `when` and `skip` expressions, and `pm.execution.setNextRequest` or `bru.setNextRequest`, choose the next step.
- Poll-until and retry-until repeat a step until an expression matches, with a timeout and backoff.
- Loops run a step over an array from a previous response or a data file. `maxSteps` and `maxLoopIterations` stop runaway workflows.
- Teardown runs after a failure. `failFast` stops the remaining steps or continues.
- `x360-rover run workflow.yaml` and `--workflow` run a workflow. Console, JSON, JUnit, and HTML reports include each step.
- The Workflows view runs a workflow and shows status, duration, and masked extracted values. Ask Copilot is available on a failed step.
- MCP and `@x360` chat can list and run workflows after confirmation.
- Postman import writes `x360.workflow.yaml` for the imported request order.
- Windows fuzz tests reuse one temporary directory, use fewer runs, and have a longer timeout.
- Workflow file references stay inside the collection or workspace. `when`, `skip`, and poll expressions need trusted scripts. Poll timeout, interval, and backoff are clamped, and results show the attempt count.
- MCP and `@x360` chat confirm a workflow once and list the steps and hosts before the run.

## 1.2.4

- gRPC responses store the real status code, status name, message, and trailers for unary and streaming calls. A successful call stays at HTTP status 200.
- YAML tests and `pm`/`bru` scripts can assert a gRPC status name such as `NOT_FOUND` or a numeric code such as `5`. The editor, CLI, and JUnit report show that status.
- The VS Code and Cursor editor can pick a client certificate, private key, custom CA, and PFX for HTTP and gRPC. The passphrase is stored as a secret and is not written to YAML.
- TLS failures explain an untrusted CA, a certificate and key mismatch, and a wrong or missing passphrase.
- A `grpcs://` URL is no longer prefixed with the collection base URL.
- The Windows importer fuzz test uses a fixed seed, fewer runs, and a longer timeout.

## 1.2.3

- The root README and the Marketplace README no longer include internal naming notes, publishing instructions, license-review notes, or criticism of other tools.
- Documentation lives in `docs/` and is read on GitHub. The product page is https://x360aitech.com/rover.

## 1.2.2

- AWS SigV4 signs a canonical query string, so keys are sorted and spaces are encoded as `%20`.
- Variable interpolation keeps a literal brace that sits immediately before `{{name}}`.
- CI verifies MinIO SigV4, Azurite SharedKey and SAS, and mock OIDC grants, and runs the extension suite on VS Code Insiders.

## 1.2.1

- Contract checks follow chained `$ref` schemas, stop on `$ref` cycles, and enforce `anyOf`, exclusive `oneOf`, string formats, and discriminators.
- `.http` request lines keep spaces in the URL and ignore a trailing HTTP version.
- A header value outside Latin-1 now fails with a clear error instead of a ByteString exception.
- Swagger 2 imports keep path parameter defaults, send body and form parameters, and map the implicit OAuth flow to a bearer token.
- Postman v2 collections import string headers, object-shaped auth, URLs without `raw`, and duplicate request names.
- Insomnia v5 YAML collections import, and duplicate Insomnia request names are uniquified.
- Bruno `collection.bru` becomes collection headers instead of a request with an empty URL.
- YAML values that contain `</...>` are no longer rejected as custom tags.
- Script variables can hold objects and arrays, and `expect(...).to.be.eql` works in imported Bruno tests.
- gRPC calls support `grpcs://` TLS and request deadlines. EdgeGrid signatures use the request scheme.
- A v2 license key is rejected when its key id does not match the signed payload.
- Contract email checks and `.http` request-line parsing no longer use polynomial regular expressions.
- Mock servers and the OAuth callback listener close idle connections immediately.
- CI validates the JUnit report with the repository license key and installs `xmllint` for the schema check.

## 1.2.0

- Run REST Client and JetBrains `.http` / `.rest` files, including variables, request names, response handlers, and request chaining.
- Postman `pm.*` and Bruno `bru.*` scripts run in the QuickJS sandbox.
- Local mock servers can start from a collection or an OpenAPI spec. The default bind address is 127.0.0.1.
- `--contract` validates responses against an OpenAPI spec and reports undocumented fields.
- Auth adds OAuth 1.0a, expanded OAuth 2.0 grants, AWS SigV4, Azure, Google, Hawk, EdgeGrid, NTLM, JWT, ASAP, cookie, and custom auth. See `docs/AUTH.md`.
- Authorization code login can capture the redirect on localhost with state and PKCE.
- Private `.http` environment values stay out of temporary YAML. Assistant tools confirm network and file actions, omit response bodies, and label output as untrusted.
- Security notes for enterprises and assistants are in `docs/SECURITY_FOR_ENTERPRISES.md` and `docs/AI_ASSISTANTS.md`.
- `.http` and `.rest` files have syntax highlighting and snippets.
- The Mocks view starts and stops a localhost mock and shows the request log.
- Negotiate uses the optional `kerberos` package when it is installed, and otherwise sends a supplied token. NTLM stays in-process.
- Azure CLI, gcloud, and managed identity report a clear error when the runtime is missing.
- PFX and P12 client certificates can be selected in the editor. The passphrase stays in the environment or the editor prompt.
- Insomnia v4/v5 import and OpenAPI, Postman, and Bruno auth mapping cover the supported auth types.
- Contract failures appear as editor diagnostics with Ask Copilot to fix.
- `pm.sendRequest` runs through the sandbox with the same TLS, redirect, SSRF, timeout, and redaction rules.
- The Auth tab uses friendly names, shows only the fields for the selected type, and can request an OAuth token.
- Offline fixtures include a Postman collection with `pm` scripts and the Petstore OpenAPI document.

## 1.1.0

- Environment manager in the Rover sidebar: create, duplicate, rename, delete, and set the active environment.
- Environment editor with variable rows, search, bulk KEY=VALUE edits, `.env` import, and non-secret `.env.example` export.
- Compare view shows each variable across environments and highlights missing values.
- Secret values stay in editor SecretStorage. YAML keeps only the secret name. The CLI resolves secrets from environment variables, `.env`, and `--env-var`.
- Variable hover shows the resolved value, masked when secret, and the scope it came from. Undefined variables offer a quick fix that creates them in the active environment.
- `x360-rover env list|create|set|unset|show` and MCP tools list, create, and update environments without returning secret values.

## 1.0.1

- CI workflows pass `X360_LICENSE_KEY` into CLI runs and skip those runs when the secret is unavailable, including fork pull requests.
- Digest authentication accepts RFC 7616 SHA-256 challenges. MD5 is used only when the server challenge requires it.
- CLI snippets and doctor output no longer print request passwords or raw proxy and CA environment values.
- YAML tag checks and variable interpolation no longer use regular expressions that can backtrack on crafted input.
- Development dependencies with published advisories were upgraded, including Vitest, Mocha, glob, and their transitive packages.
- Documentation now states that WebSocket, Server-Sent Events, and gRPC are supported in v1.0.0.
- Marketplace packaging rewrites screenshot links to the public `packages/vscode` paths.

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

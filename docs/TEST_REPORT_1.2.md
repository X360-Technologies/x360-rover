# X360 Rover 1.2 test report

Branch `cursor/bug-hunt-1-2-1-8d9f`, based on `develop` at `8b0a6a8` (1.2.0). Fixes ship as 1.2.1.

Local runs used the built CLI and the packaged `x360-rover-1.2.1.vsix`. Pull-request checks are the CI evidence once this branch is pushed. The scheduled real-world workflow is separate from pull-request CI.

## Bugs found and fixed

| ID | Area | Repro | Fix | Regression |
| --- | --- | --- | --- | --- |
| B1 | Contract | A response schema `{ "$ref": "#/components/schemas/A" }` where `A` refs `B` `{ "type": "string" }` accepted the number `12`. | Follow chained `$ref` values and keep sibling keywords when a cycle is reached. | `packages/core/test/bug-hunt-121.test.ts` |
| B2 | Contract | `anyOf` was ignored, so `true` passed a string-or-number schema. | Require at least one `anyOf` branch to match. | same |
| B3 | Contract | `oneOf` passed when two branches both matched. | Require exactly one `oneOf` match. | same |
| B4 | Contract | `format: email` accepted `not-an-email`. | Check email, uuid, uri, date, date-time, ipv4, and ipv6 formats. | same |
| B5 | Contract | A discriminator object without the tag property passed. | Require the discriminator property. | same |
| B6 | `.http` | `GET https://example.test/search?q=a b HTTP/1.1` parsed the URL as `https://example.test/search?q=a`. | Keep the rest of the request line and drop a trailing HTTP version. | same |
| B7 | HTTP | Header `X-Emoji: snowman ☃` threw `Cannot convert argument to a ByteString`. | Fail with a clear header error. | same |
| B8 | OpenAPI import | Swagger Petstore import mapped implicit OAuth to client credentials with an empty token URL, dropped Swagger 2 body parameters, left required query defaults empty, and resolved missing path parameters to an empty URL segment. | Map implicit OAuth to a bearer `{{token}}`, import body and form parameters, use parameter defaults, and seed path variables. | same |

## Matrix

| Area | Cases | Result | Evidence |
| --- | --- | --- | --- |
| Packaged VSIX | Install `x360-rover-1.2.1.vsix` into VS Code 1.151.1 via `@vscode/test-electron`. Activate, register all 29 contributed commands, open the walkthrough, open and run a request, copy curl. | PASS | `node packages/vscode/out/test/runVsix.js` — 2 passing |
| Extension host | Development-host suite: activation, tree, run, environments, trust, walkthrough, import cancel, auth labels, protocol editor. | PASS | `npm run test -w x360-rover` — 18 passing |
| Restricted Mode | Existing trust checks block collection runs, `.http` runs, and mocks when the workspace is untrusted. | PASS | extension test `opens a request, copies curl, and reports workspace trust` |
| Live REST | JSONPlaceholder, DummyJSON, ReqRes, httpbin methods, redirects, gzip/deflate/brotli, cookies, basic/digest/bearer, 418, delay, form, XML, bytes, stream, unicode, 429, multipart, Postman Echo, Open-Meteo. | PASS | `examples/real-world/*` CLI runs |
| Live protocols | GraphQL countries and Rick and Morty, SOAP Add on dneonline, Cloudflare HTTP/2 GET, `wss://echo.websocket.org`. | PASS | same |
| Live extras | GitHub REST `/repos/X360-Technologies/x360-rover` returned 200. Wikimedia recent-changes SSE returned events. httpbin `/status/204` and `/etag` 304 responded. Petstore import then `findByStatus` and `/store/inventory` returned 200. | PASS | local CLI and curl |
| Auth verifiers | Basic, digest, and bearer against httpbin. Other signers stay covered by the hermetic core suite (SigV4, OAuth1, Hawk, EdgeGrid, JWT, NTLM, digest, mTLS). | PASS | httpbin collection and `npm run test -w @x360ai/rover-core` |
| `.http` | Variables, `http-client.env.json`, request names, handlers, response chaining, dynamic `$timestamp`. | PASS | core tests and a local chained `.http` run |
| Importers | Petstore Swagger 2 import produced 20 requests. After B8, findByStatus and inventory ran successfully. | PASS | CLI import and run |
| Contract | Chained `$ref`, cycle, `anyOf`, exclusive `oneOf`, formats, discriminator, OpenAPI 3.1 null type arrays, `allOf`. | PASS after fixes | `bug-hunt-121.test.ts` and existing contract tests |
| Edge cases | 204 empty body, 11 MB body, 8 KB query, emoji URL encoding, Latin-1 header, IPv6 loopback, HEAD, OPTIONS, `file:` redirect blocked. | PASS | local HTTP server |
| CLI | Local run needs no license. `CI=true` without a key exits 2. `X360_LICENSE_GRACE=eval` warns and continues. `--env-var` secret was not printed. JUnit and JSON reports were written. | PASS | CLI invocations |
| Security | `file:` redirect rejected. Secret absent from CLI output. AI context redaction covered by the extension test. | PASS | local redirect and extension test |
| Fuzz | Existing fast-check coverage for YAML, variables, redaction, and importers. | PASS | `packages/core/test/fuzz.test.ts` |
| Unit suites | Core 103 tests, CLI 29 tests. | PASS | vitest |

## Coverage

Core statement coverage: 90.07% (3223/3578). Branch coverage: 73.79%. Line coverage: 93.56%.

## Not tested, and why

- VS Code Insiders and Cursor were not installed in this environment. The packaged extension was installed and run in VS Code stable 1.151.1. Cursor uses the same extension host APIs.
- GitHub GraphQL returned 403 without a token. Public GitHub REST was checked.
- `grpcb.in:9000` failed the TLS handshake from this environment. gRPC unary and streaming stay covered by the local protocol tests.
- `http2.golang.org/reqinfo` returned 404 and `nghttp2.org/httpbin` returned 502. HTTP/2 was checked against Cloudflare.
- `dataaccess.com` closed the HTTP/2 stream. The dneonline calculator SOAP service was used.
- No public OAuth2 client-credentials provider without signup was available. Client credentials stay covered by the local token server tests.
- A commercial CI license key was not present, so the licensed CI path was checked with grace mode and the missing-key exit code.
- Docker Hub image `x360ai/rover`, Azure Pipelines, and Jenkins were not executed as hosted services. The CLI entrypoint, exit codes, and JUnit output were checked locally. The Dockerfile still starts `node /app/packages/cli/dist/cli.js`.
- Windows path and CRLF cases are covered by the existing cross-platform CI matrix, which this Linux environment cannot execute locally.
- Dialog commands such as New Collection wait for user input. They were registered from the installed VSIX and cancelled cleanly in the development-host suite.

## Screenshots

The 1.2 editor screenshots remain the visual record for auth, `.http`, mocks, and contract diagnostics:

- `packages/vscode/media/screenshots/auth-dark.png`
- `packages/vscode/media/screenshots/auth-light.png`
- `packages/vscode/media/screenshots/auth-hc.png`
- `packages/vscode/media/screenshots/http-dark.png`
- `packages/vscode/media/screenshots/mocks-dark.png`
- `packages/vscode/media/screenshots/contract-dark.png`

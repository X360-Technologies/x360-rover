[Docs home](README.md)

# X360 Rover 1.2 test report

Round 3 is branch `cursor/round-3-verifiers-8d9f`, based on `develop` at `4847ca9` (1.2.1). Product fixes ship as 1.2.2.

## Round 3

| ID | Area | Repro | Fix | Regression |
| --- | --- | --- | --- | --- |
| B19 | AWS SigV4 | MinIO rejected `prefix=hello world` because the canonical query used `URLSearchParams` encoding and left keys unsorted. | Sort encoded query pairs and encode with RFC 3986. | `aws-query-122.test.ts` and the MinIO CI job |
| B20 | Variables | `{{{host}}}` treated `{host` as the variable name and replaced the token with an empty string. | Use the innermost `{{` before the closing braces. | `fuzz.test.ts` |

Round 3 checks:

- MinIO: SigV4 put/get, unsigned payload, query with a space, and STS session token. Local run against MinIO RELEASE.2025-04-22 passed. Official `minio/minio` images are no longer publicly pullable, so CI downloads that same release binary and checks its published SHA-256.
- Azurite: SharedKey container create/list and a service SAS. Local run passed.
- Mock OIDC `ghcr.io/navikt/mock-oauth2-server:8.1.1`: discovery, client credentials, authorization code with PKCE, refresh, JWT bearer, token exchange, and private_key_jwt. Client credentials on that server do not return a refresh token, so the refresh grant uses the refresh token from the authorization-code response. Device code is not implemented by that server, so the test uses a local device-code endpoint when discovery has no device authorization URL.
- gRPC: plaintext, TLS, and mTLS each cover unary, server stream, client stream, bidi, reflection, metadata auth, deadline, and an INTERNAL status. `grpc-122.test.ts` passed.
- Fuzz: 1000 runs each for YAML, collection load, `.http`, Postman, Bruno, Insomnia, OpenAPI, Swagger, curl, interpolation, JSONPath/extract, contract validation, and redaction.
- Collection soak: 1000 requests, 60s budget, heap snapshot delta under 80 MiB.
- VS Code Insiders: the `test (ubuntu-latest, 20)` job runs the extension suite through `@vscode/test-electron` with `X360_VSCODE_VERSION=insiders`. On commit `8e9cffc` that job downloaded `vscode-linux-x64-insiders` and reported 18 passing.
- Commit `8e9cffc` failed `docker` because the CLI still printed `1.2.1`, and failed `verifiers` because `minio/minio` is no longer publicly pullable.

| Item | What ran | Result | Evidence |
| --- | --- | --- | --- |
| 4. VS Code Insiders | `@vscode/test-electron` downloaded Insiders and ran the same 18 extension tests as stable, on `ubuntu-latest` with `xvfb-run`. | PASS on `8e9cffc` | [ubuntu 20 job](https://github.com/X360-Technologies/x360-rover/actions/runs/53198434514/job/164739761317): `Validated version: insiders`, `vscode-linux-x64-insiders`, `18 passing` |

The sections below are the 1.2.1 record from pull request #14.

Local runs used the built CLI, VS Code stable 1.151.1, and VS Code Insiders. Pull request [#14](https://github.com/X360-Technologies/x360-rover/pull/14) is the CI record. The green commit is `7f6f53f`.

- CI: https://github.com/X360-Technologies/x360-rover/actions/runs/53196814477
- Security: https://github.com/X360-Technologies/x360-rover/actions/runs/53196814479
- Ubuntu 20 JUnit check: `reports/x360-junit.xml validates`
- License job: valid key accepted, tampered key rejected, wrong kid rejected

## Bugs found and fixed

| ID | Area | Repro | Fix | Regression |
| --- | --- | --- | --- | --- |
| B1 | Contract | Chained `$ref` accepted a value of the wrong type. | Follow chained `$ref` values and keep sibling keywords on a cycle. | `packages/core/test/bug-hunt-121.test.ts` |
| B2 | Contract | `anyOf` was ignored. | Require one matching `anyOf` branch. | same |
| B3 | Contract | `oneOf` passed when two branches matched. | Require exactly one match. | same |
| B4 | Contract | `format: email` accepted `not-an-email`. | Check email, uuid, uri, date, date-time, ipv4, and ipv6. | same |
| B5 | Contract | A discriminator object could omit its tag. | Require the discriminator property. | same |
| B6 | `.http` | A URL with a space was truncated. | Keep the rest of the request line and drop the HTTP version. | same |
| B7 | HTTP | A non-Latin-1 header threw a ByteString error. | Fail with a clear header error. | same |
| B8 | OpenAPI | Swagger 2 import dropped bodies, defaults, and implicit OAuth. | Import those fields and map implicit OAuth to a bearer token. | same |
| B9 | Postman | Official v2 examples crashed on string headers and object auth, dropped URLs without `raw`, and duplicate names made the collection unloadable. | Accept those shapes and uniquify duplicate names. | same |
| B10 | Insomnia | A v5 YAML collection failed JSON parsing, and duplicate v4 names made the collection unloadable. | Import `collection.insomnia.rest/5.0` and uniquify names. | same |
| B11 | Bruno | `collection.bru` was imported as a request with an empty URL, so the sample collection would not load. | Store collection headers and skip `collection.bru` as a request. | local import of `usebruno/bruno` test collection |
| B12 | YAML | Imported HTML such as `Hello Bruno!</h2>` was rejected as a custom YAML tag. | Treat `!<` as a tag only in tag position. | `bug-hunt-121.test.ts` |
| B13 | Scripts | Bruno `bru.setVar` stringified objects, and `expect(...).to.be.eql` was not a function. | Store objects as JSON, resolve dotted paths, and accept `to.be.eql`. | Bruno sample request `objects/arrays interpolation` |
| B14 | gRPC | `grpcs://` used insecure credentials, and request timeouts were not deadlines. | Use TLS credentials for `grpcs://` and apply the request deadline. | `packages/core/test/verifiers-121.test.ts` |
| B15 | EdgeGrid | The signature always used the `https` scheme. | Use the request URL scheme. | same |
| B16 | Mock | Stopping a mock or the OAuth callback listener could wait on an idle keep-alive connection. On Windows CI the coverage test that closes those servers exceeded the 5s limit. | Close idle connections before `server.close()`. The coverage test now calls a local server and allows 20s. | `bug-hunt-121.test.ts` |
| B17 | CI | The JUnit schema check ran the CLI on GitHub Actions without `X360_LICENSE_KEY`, so the licensed CI gate exited 2. | Pass the repository license secret and skip the step when the secret is unavailable. | CI job `test (ubuntu-latest, 20)` |
| B18 | CI | After the license fix, the same job failed because `ubuntu-latest` does not include `xmllint`. | Install `libxml2-utils` before the JUnit schema check. | CI job `test (ubuntu-latest, 20)` |

## Matrix

| Area | Cases | Result | Evidence |
| --- | --- | --- | --- |
| VS Code stable | Packaged VSIX install, command registration, walkthrough, open, run, copy curl. Development-host suite. | PASS | 2 packaged tests and 18 extension tests |
| VS Code Insiders | Same development-host suite via `@vscode/test-electron` `insiders`. | PASS | 18 passing |
| Cursor | Cursor is not installed in this environment. | SKIP | same extension host APIs as VS Code |
| Live REST and protocols | JSONPlaceholder, DummyJSON, ReqRes, httpbin, Postman Echo, GraphQL, SOAP, Open-Meteo, Cloudflare HTTP/2, WebSocket echo, GitHub REST, Wikimedia SSE. | PASS | CLI collection runs |
| gRPC | Local TLS server: unary success, metadata auth, deadline, and error status. `grpcb.in:9000` accepted TCP but the gRPC client could not establish a connection. | PASS locally | `verifiers-121.test.ts` |
| OAuth2 | Local provider: discovery, client credentials, browserless PKCE callback, device code, refresh, JWT bearer, token exchange, private_key_jwt. | PASS | `verifiers-121.test.ts` |
| Auth verifiers | API key header/query/cookie, digest MD5, MD5-sess, SHA-256, auth-int, Hawk, OAuth1, EdgeGrid, JWT HS256, AWS SigV4, Azure SharedKey, NTLM handshake, mTLS PEM and PFX. | PASS | `verifiers-121.test.ts` |
| Importers | Postman newman sample, collection-v2, digest, hawk, oauth1, nested collection. Bruno sample repo, 227 requests loaded. Insomnia v4 fixture ran Example 1. Insomnia v5 collection imported. GitHub OpenAPI imported 1307 requests and `/zen` returned 200. Stripe OpenAPI imported 612 requests. | PASS | CLI import and run |
| Network | NO_PROXY bypass, proxy forward, custom CA, expired certificate, DNS failure, connection reset, cancellation, 304, CRLF, path with spaces, 1000-request load. Existing soak covers 10000 requests. | PASS | `network-121.test.ts` and `soak.test.ts` |
| CLI | JUnit XML validates against `schemas/junit.xsd`. License key is not printed. Missing CI key exits non-zero. Docker image reports 1.2.1 and writes JUnit. | PASS | [CI run](https://github.com/X360-Technologies/x360-rover/actions/runs/53196814477) |
| Security | Secret `super-secret-leak-token-999` was absent from console, debug, JSON, JUnit, HTML, and history. `file:` redirects and SSRF checks remain in `security.test.ts`. | PASS | local scan |
| Fuzz | YAML, interpolation, curl, Bruno, Postman, OpenAPI, Insomnia, `.http`, JSONPath, and contract validation. | PASS | `fuzz.test.ts` |
| Unit suites | Core 117, CLI 29. Matrix: Ubuntu, Windows, and macOS on Node 20 and 22. | PASS | [CI run](https://github.com/X360-Technologies/x360-rover/actions/runs/53196814477) |

## Coverage

Core statement coverage after this pass: 90.18%.

## Not tested, and why

- Cursor is not installed here.
- MinIO, LocalStack, and Azurite were not started because Docker is not installed in this environment. The same signatures were checked by independent local verifiers. The CI workflow now builds and runs the Docker image.
- This agent environment does not have `X360_LICENSE_KEY`. The CI license job used the repository secret: the valid key was accepted, and tampered and wrong-kid keys were rejected. Unit tests cover an expired token signed with a test key. A valid expired production token cannot be minted without the production private key.
- The code-scanning alerts API returned 403 for this token. The CodeQL check on `7f6f53f` succeeded, the earlier CodeQL review threads are resolved, and Dependabot reports 0 open alerts.
- `grpcb.in:9000` did not complete a gRPC connection from this environment.
- Stripe live calls need a secret key.
- Azure Pipelines and Jenkins were not run as hosted services. The CLI exit codes and JUnit output were checked locally.

## Screenshots

- `packages/vscode/media/screenshots/auth-dark.png`
- `packages/vscode/media/screenshots/http-dark.png`
- `packages/vscode/media/screenshots/mocks-dark.png`
- `packages/vscode/media/screenshots/contract-dark.png`

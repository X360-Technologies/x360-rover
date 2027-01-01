[Docs home](README.md)

# Compatibility matrix

Recorded by running `x360-rover` against public services. External APIs can change or flake, so the scheduled workflow is separate from pull-request CI.

| API type | Service | Requests | Result | Notes |
| --- | --- | --- | --- | --- |
| REST JSON CRUD | jsonplaceholder.typicode.com | 5 | PASS | List, get, create, update, delete |
| REST login and bearer chain | dummyjson.com | 3 | PASS | Login extracts `accessToken`, next request sends it |
| REST pagination | dummyjson.com and reqres.in | 2 | PASS | `limit`/`skip` and `page=2` |
| HTTP methods, headers, query | httpbin.org | 6 | PASS | GET, POST, PUT, PATCH, DELETE, custom header |
| Cookies and redirects | httpbin.org | 2 | PASS | Cookie set and one redirect followed |
| Compression | httpbin.org | 3 | PASS | gzip, deflate, brotli |
| Auth | httpbin.org and postman-echo.com | 4 | PASS | Basic, digest, bearer |
| Status, delay, 429 | httpbin.org | 3 | PASS | 418, 1s delay, 429 observed |
| Bodies | httpbin.org | 4 | PASS | form, raw XML, multipart file, binary bytes |
| Streaming and unicode | httpbin.org | 2 | PASS | `/stream/3` and `/encoding/utf8` |
| GraphQL | countries.trevorblades.com, rickandmortyapi.com | 3 | PASS | Variables and an error payload |
| SOAP/XML | dneonline.com calculator | 1 | PASS | SOAP 1.1 Add returned 5 |
| No-key public API | api.open-meteo.com | 1 | PASS | Forecast, no signup |
| HTTP/2 capable host | www.cloudflare.com | 1 | PASS | HTTPS GET succeeded. The client negotiates HTTP/2 only when `--http2` is set |
| Echo | postman-echo.com | 2 | PASS | GET and basic auth |
| OpenAPI import | Petstore 3.0 | 19 imported, 1 run | PASS | Relative server `/api/v3` becomes `{{baseUrl}}/api/v3`. Required query values still need to be filled in |
| OpenAPI import | Petstore Swagger 2.0 | 20 imported | PASS | Parsed |
| OpenAPI import | GitHub REST description | 1307 imported | PASS | Parsed. Live calls need a token, so they were not run |
| OpenAPI import | Stripe OpenAPI | 612 imported | PASS | Parsed. Live calls need a secret key, so they were not run |
| WebSocket | echo.websocket.org | 1 | PASS | `examples/real-world/websocket` sends `hello-rover` and checks the echo |
| Server-Sent Events | Local mock and the request editor | covered in unit tests | PASS | Public SSE hosts were not required for the v1.0.0 protocol work |
| gRPC | Local mock with proto and reflection | unary, server, client, bidi | PASS | Covered by hermetic tests. No public gRPC echo was required for the compatibility run |

## Supported in v1.0.0

- HTTP, WebSocket, Server-Sent Events, and gRPC, including gRPC unary and the three streaming modes.

## Not covered by the public compatibility run

- A public OAuth2 client-credentials provider that needs no signup was not available. Client-credentials auth is covered by the local hermetic tests.
- APIs that require a paid key or account signup were skipped.
- The dataaccess.com number-conversion SOAP host closed the connection from this environment. The calculator SOAP service was used instead.

## How to rerun

```bash
npm run build
node packages/cli/dist/cli.js run examples/real-world/httpbin --env public
```

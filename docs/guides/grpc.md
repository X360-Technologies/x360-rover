# gRPC testing

## Contents

- [Before you start](#before-you-start)
- [Load a service with reflection](#load-a-service-with-reflection)
- [Import a proto file](#import-a-proto-file)
- [Unary calls](#unary-calls)
- [Server streaming](#server-streaming)
- [Client streaming](#client-streaming)
- [Bidirectional streaming](#bidirectional-streaming)
- [Auth and metadata](#auth-and-metadata)
- [TLS and mutual TLS](#tls-and-mutual-tls)
- [Deadlines](#deadlines)
- [Assertions](#assertions)
- [CI](#ci)
- [Related](#related)

X360 Rover tests gRPC from VS Code, Cursor, and the `x360-rover` CLI. Set `request.protocol` to `grpc`. The call needs `grpc.service` and `grpc.method`, plus either `grpc.protoPath` or `grpc.useReflection: true`.

![gRPC call log](../../packages/vscode/media/screenshots/grpc-editor.png)

Since 1.2.4, a gRPC call records the real status code and status name. A successful call stays at HTTP status `200`, so collections that already test `res.status === 200` still pass. The gRPC result is stored separately: `grpc.code` is `0` for `OK`, and `grpc.status` is the name, such as `OK`, `NOT_FOUND`, or `UNAUTHENTICATED`.

## Before you start

1. Open a collection folder in VS Code or Cursor.
2. Create a request, or add a `*.x360.yaml` file.
3. Choose gRPC in the protocol selector. The editor loads services and methods from the proto file or reflection and fills a JSON template.

The sample collection is `examples/protocols`.

## Load a service with reflection

Use reflection when the server exposes it:

```yaml
kind: request
name: Say with reflection
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  grpc:
    useReflection: true
    service: echo.Echo
    method: Say
    message: '{"text":"hello"}'
    streaming: unary
```

## Import a proto file

Point `grpc.protoPath` at a `.proto` file inside the collection:

```yaml
kind: request
name: Say hello
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  timeoutMs: 5000
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Say
    message: '{"text":"hello"}'
    streaming: unary
    useReflection: false
tests:
  - name: call succeeded
    expression: res.status === 200 && grpc.status === "OK"
  - name: status code
    expression: grpc.code === 0
```

This request validates against `packages/core/schemas/request.schema.json`. The status assertion is available since 1.2.4.

## Unary calls

`streaming: unary` sends one message and expects one response. The response body is the JSON form of that message, for example `res.body.text`.

## Server streaming

```yaml
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Lots
    streaming: server
    message: '{"text":"n"}'
tests:
  - name: two replies
    expression: res.body.messages.length === 2
```

Server streaming stores the replies in `res.body.messages`.

## Client streaming

```yaml
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Collect
    streaming: client
    messages:
      - '{"text":"a"}'
      - '{"text":"b"}'
```

Client streaming sends `grpc.messages`, or a JSON array in `grpc.message`, and records the single response body.

## Bidirectional streaming

```yaml
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Chat
    streaming: bidi
    message: |
      [
        { "text": "one" },
        { "text": "two" }
      ]
tests:
  - name: replies
    expression: res.body.messages.length === 2
```

## Auth and metadata

Request headers are sent as gRPC metadata. A bearer token can be a header, or an auth type that writes `Authorization`.

```yaml
headers:
  - name: authorization
    value: "Bearer {{process.env.GRPC_TOKEN}}"
```

Keep the token in the environment or a gitignored `.env` file. See [Environments and secrets](environments-secrets.md).

## TLS and mutual TLS

Use `grpcs://` for TLS. From the CLI, pass a custom CA with `--cacert`. For mutual TLS, pass the client certificate and key, or a PFX:

```bash
x360-rover run ./examples/protocols --cacert ca.pem --cert client.pem --key client-key.pem
x360-rover run ./examples/protocols --cacert ca.pem --pfx client.pfx
```

Prefer `X360_CLIENT_CERT_PASSPHRASE` for the PFX passphrase. `--passphrase` also works, and a command-line value can remain in shell history.

Since 1.2.4, the editor Auth tab can set the client certificate, client key, custom CA, or PFX for HTTP and gRPC. Store the passphrase with **Store passphrase**. It stays in SecretStorage and is not written to YAML. AI tools see the secret name only.

| Problem | What X360 Rover reports |
| --- | --- |
| Server certificate is not trusted | Choose the CA that signed it. |
| Certificate and key do not match | Choose the certificate and key that were issued together. |
| Passphrase is wrong or missing | Store the passphrase as a secret and try again. |

## Deadlines

`timeoutMs` on the request, or `--timeout` on the CLI, becomes the gRPC deadline.

```yaml
request:
  timeoutMs: 5000
```

## Assertions

Assert the response body. Since 1.2.4, also assert the real gRPC status code and status name.

| Field | Meaning |
| --- | --- |
| `res.status` | HTTP-style status. A successful gRPC call stays at `200`. A failed call uses the numeric gRPC code. |
| `grpc.code` | Numeric status. `0` is OK. |
| `grpc.status` | Name, such as `OK`, `NOT_FOUND`, or `UNAUTHENTICATED`. |
| `grpc.message` | Status message from the server. |
| `grpc.details` | Status details. |
| `grpc.trailers` | Trailing metadata. |

The editor response panel, the CLI summary, and the JUnit test name show the gRPC status. A non-OK status fails the run unless a test asserts that status and passes.

```yaml
tests:
  - name: call succeeded
    expression: res.status === 200 && grpc.status === "OK"
  - name: status code
    expression: grpc.code === 0
  - name: echo text
    expression: res.body.text === "echo:hello"
```

A missing item can be asserted with the shipped status expressions:

```yaml
tests:
  - name: Missing item
    expression: grpc.status === "NOT_FOUND"
  - name: Status code
    expression: response.status === 5
```

Postman and Bruno scripts can use the same fields:

```javascript
pm.test("not found", () => pm.response.to.have.status("NOT_FOUND"));
pm.test("code", () => pm.expect(pm.response.grpc.code).to.equal(5));
test("bru status", () => expect(res.grpc.status).to.equal("NOT_FOUND"));
```

`pm.response.to.have.status` accepts `200` for a successful call, the numeric gRPC code, or the status name.

For streams, assert `res.body.messages`.

## CI

```yaml
- run: npx @x360ai/rover run ./examples/protocols --reporter junit --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
    GRPC_TOKEN: ${{ secrets.GRPC_TOKEN }}
```

Commercial CI/CD needs `X360_LICENSE_KEY`. See [CI/CD](../ci/overview.md) and [gRPC tests in CI](../answers/grpc-tests-in-ci.md).

## Related

- [Protocols](protocols.md)
- [Authentication](auth.md)
- [Scripting](scripting.md)
- [gRPC testing in VS Code](../answers/grpc-testing-vscode.md)
- [gRPC client for VS Code](../answers/grpc-client-vscode.md)
- [gRPC testing in Cursor](../answers/grpc-testing-cursor.md)
- [grpcurl alternative](../answers/grpcurl-alternative.md)
- [Test a gRPC API](../answers/test-grpc-api.md)
- [gRPC server reflection](../answers/grpc-server-reflection.md)
- [gRPC proto file testing](../answers/grpc-proto-file-testing.md)
- [gRPC metadata, auth, and TLS](../answers/grpc-metadata-auth-tls.md)
- [gRPC streaming](../answers/grpc-streaming-testing.md)
- [gRPC bidirectional streaming](../answers/grpc-bidirectional-streaming.md)
- [gRPC tests in CI](../answers/grpc-tests-in-ci.md)
- [gRPC test automation in CI](../answers/grpc-test-automation-ci.md)
- [YAML reference](../reference/yaml.md)
- Product page: [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing)

---

[Docs home](../README.md) · Previous: [Protocols](protocols.md) · Next: [Data-driven runs](data-driven.md)

# gRPC

## Contents

- [Call a method](#call-a-method)
- [Status assertions](#status-assertions)
- [TLS and client certificates](#tls-and-client-certificates)
- [Related](#related)

X360 Rover sends unary, server-streaming, client-streaming, and bidirectional gRPC calls from the request editor and from `x360-rover`. A call needs `grpc.service` and `grpc.method`, plus `grpc.protoPath` or `grpc.useReflection: true`.

![gRPC call log](../../packages/vscode/media/screenshots/grpc-editor.png)

## Call a method

```yaml
kind: request
name: Say hello
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:50051
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Say
    streaming: unary
    message: '{"text":"hi"}'
```

`grpc.streaming` is `unary`, `server`, `client`, or `bidi`. Client and bidirectional calls send `grpc.messages`, or a JSON array in `grpc.message`. `grpcs://` uses TLS. The request timeout is the gRPC deadline.

A successful call keeps HTTP status `200`, so collections that already test `res.status === 200` still pass. The response also stores the gRPC result:

| Field | Meaning |
| --- | --- |
| `grpc.code` | Numeric status. `0` is OK. |
| `grpc.status` | Name, such as `OK`, `NOT_FOUND`, or `UNAUTHENTICATED`. |
| `grpc.message` | Status message from the server. |
| `grpc.details` | Status details. |
| `grpc.trailers` | Trailing metadata. |

The editor response panel, the CLI summary, and the JUnit test name show the gRPC status. A non-OK status fails the run unless a test asserts that status and passes.

## Status assertions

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

## TLS and client certificates

On the Auth tab, choose the client certificate, private key, custom CA, or PFX. The same files are used for HTTP and gRPC. Store the passphrase with **Store passphrase**. It stays in the editor secret store and is not written to YAML. AI tools see the secret name only.

| Problem | What Rover reports |
| --- | --- |
| Server certificate is not trusted | Choose the CA that signed it. |
| Certificate and key do not match | Choose the certificate and key that were issued together. |
| Passphrase is wrong or missing | Store the passphrase as a secret and try again. |

The CLI uses `--cert`, `--key`, `--cacert`, and `--pfx`. The passphrase comes from `--passphrase`, SecretStorage in the editor, or `X360_CLIENT_CERT_PASSPHRASE`.

## Related

- [Protocols](protocols.md)
- [Authentication](auth.md)
- [Scripting](scripting.md)
- [YAML reference](../reference/yaml.md)

---

[Docs home](../README.md) · Previous: [Protocols](protocols.md) · Next: [Data-driven runs](data-driven.md)

# gRPC metadata, auth, and TLS

X360 Rover sends request headers as gRPC metadata, including a bearer token. Use grpcs:// for TLS. The CLI accepts a custom CA, client certificate, key, and PFX. Since 1.2.4, the editor Auth tab can set those files, and the passphrase stays in SecretStorage.

## Steps

1. Add an `authorization` header that references an environment secret.
2. Use `grpcs://` when the server requires TLS.
3. Pass `--cacert` for a private CA, or choose the custom CA on the Auth tab since 1.2.4.
4. For mutual TLS, pass `--cert` and `--key`, or `--pfx`, on the CLI. Since 1.2.4, the Auth tab can set the client certificate, client key, or PFX. Store the passphrase as a secret. Prefer `X360_CLIENT_CERT_PASSPHRASE` over `--passphrase`.

## Example

The status assertion in this example is available since 1.2.4.


```yaml
kind: request
name: Say with metadata
request:
  protocol: grpc
  method: POST
  url: grpcs://127.0.0.1:8767
  headers:
    - name: authorization
      value: "Bearer {{process.env.GRPC_TOKEN}}"
  timeoutMs: 5000
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Say
    message: '{"text":"hello"}'
    streaming: unary
tests:
  - name: call succeeded
    expression: res.status === 200 && grpc.status === "OK"
  - name: status code
    expression: grpc.code === 0
```

```bash
x360-rover run ./my-api --cacert ca.pem --cert client.pem --key client-key.pem
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC proto file testing](grpc-proto-file-testing.md) · Next: [gRPC bidirectional streaming](grpc-bidirectional-streaming.md)

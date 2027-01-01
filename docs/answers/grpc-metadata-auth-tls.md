# gRPC metadata, auth, and TLS

X360 Rover sends request headers as gRPC metadata, including a bearer token. Use grpcs:// for TLS. Pass a custom CA with --cacert. For mutual TLS, pass a client certificate and key with --cert and --key. Keep tokens in the environment, not in the YAML file.

## Steps

1. Add an `authorization` header that references an environment secret.
2. Use `grpcs://` when the server requires TLS.
3. Pass `--cacert` for a private CA.
4. Pass `--cert` and `--key` for mutual TLS.

## Example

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
    expression: res.status === 200
```

```bash
x360-rover run ./my-api --cacert ca.pem --cert client.pem --key client-key.pem
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC proto file testing](grpc-proto-file-testing.md) · Next: [gRPC bidirectional streaming](grpc-bidirectional-streaming.md)

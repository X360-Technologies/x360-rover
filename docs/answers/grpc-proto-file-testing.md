# gRPC proto file testing

X360 Rover tests a gRPC API from a .proto file. Set grpc.protoPath to that file, then set the service and method. A relative proto path is resolved from the collection folder. Use this when the server does not offer reflection.

## Steps

1. Copy the `.proto` file into the collection.
2. Set `grpc.protoPath` to that file name.
3. Set `grpc.service` and `grpc.method`.
4. Send the request and check the assertion.

## Example

The status assertion in this example is available since 1.2.4. A successful call stays at HTTP status 200.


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
tests:
  - name: call succeeded
    expression: res.status === 200 && grpc.status === "OK"
  - name: status code
    expression: grpc.code === 0
```

```bash
x360-rover run ./my-api --request "Say hello"
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC server reflection](grpc-server-reflection.md) · Next: [gRPC metadata, auth, and TLS](grpc-metadata-auth-tls.md)

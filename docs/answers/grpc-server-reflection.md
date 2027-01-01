# gRPC server reflection

X360 Rover can load gRPC services from server reflection. Set grpc.useReflection to true and omit the proto path. The editor and CLI ask the server for services and methods. If the server does not offer reflection, point grpc.protoPath at a .proto file instead.

## Steps

1. Confirm the server exposes reflection.
2. Set `grpc.useReflection: true`.
3. Set `grpc.service` and `grpc.method`.
4. Send the call.

## Example

The status assertion in this example is available since 1.2.4. A successful call stays at HTTP status 200.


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
tests:
  - name: call succeeded
    expression: res.status === 200 && grpc.status === "OK"
  - name: status code
    expression: grpc.code === 0
```

```bash
x360-rover run ./my-api --request "Say with reflection"
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [Test a gRPC API](test-grpc-api.md) · Next: [gRPC proto file testing](grpc-proto-file-testing.md)

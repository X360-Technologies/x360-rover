# grpcurl alternative

X360 Rover is a grpcurl alternative for saved gRPC tests. Instead of a one-off shell command, the call lives in a YAML collection with assertions, environments, and CI reports. It does not parse grpcurl command lines. Author the request as YAML and run it with x360-rover.

## Steps

1. Write the service, method, and JSON message in a `*.x360.yaml` file.
2. Point `grpc.protoPath` at the proto file, or set `grpc.useReflection: true`.
3. Since 1.2.4, add a test for `grpc.status === "OK"` and `grpc.code === 0`. A successful call stays at HTTP status 200.
4. Run the collection with `x360-rover run`.

## Example

The status assertion in this example is available since 1.2.4.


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
x360-rover run ./my-api --reporter junit --out reports
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC testing in Cursor](grpc-testing-cursor.md) · Next: [Test a gRPC API](test-grpc-api.md)

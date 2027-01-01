# Test a gRPC API

To test a gRPC API with X360 Rover, save the call as a YAML request, load the service definition, and send the message. Assert the response body. Since 1.2.4, also assert the gRPC status name and code, such as OK, NOT_FOUND, or UNAUTHENTICATED.

## Steps

1. Create a collection with `x360-rover init`.
2. Add a gRPC request for the method under test.
3. Add assertions on `res.body`. Since 1.2.4, assert `grpc.status` and `grpc.code`. A successful call stays at HTTP status 200.
4. Run the request in the editor or with the CLI.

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
x360-rover run ./my-api --request "Say hello"
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [grpcurl alternative](grpcurl-alternative.md) · Next: [gRPC server reflection](grpc-server-reflection.md)

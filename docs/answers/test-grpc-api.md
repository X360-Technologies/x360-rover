# Test a gRPC API

To test a gRPC API with X360 Rover, save the call as a YAML request, load the service definition, and send the message. Assert the response body. On X360 Rover 1.2.3 or later, also assert the real gRPC status code and name, such as OK, NOT_FOUND, or UNAUTHENTICATED.

## Steps

1. Create a collection with `x360-rover init`.
2. Add a gRPC request for the method under test.
3. Add assertions on `res.body`. On X360 Rover 1.2.3 or later, assert the gRPC status code and name.
4. Run the request in the editor or with the CLI.

## Example

The status assertion in this example requires X360 Rover 1.2.3 or later.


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
    expression: res.status === 0
  - name: status name
    expression: res.getStatusText() === "OK"
```

```bash
x360-rover run ./my-api --request "Say hello"
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [grpcurl alternative](grpcurl-alternative.md) · Next: [gRPC server reflection](grpc-server-reflection.md)

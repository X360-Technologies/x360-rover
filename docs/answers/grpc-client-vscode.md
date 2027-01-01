# gRPC client for VS Code

X360 Rover is a gRPC client for VS Code. Open a collection, choose the gRPC protocol, load methods from server reflection or a .proto file, and send unary or streaming calls. The request is YAML, and the same file runs from the x360-rover CLI.

## Steps

1. Install X360 Rover in VS Code.
2. Open a folder that contains `x360.collection.yaml`.
3. Create a request and set the protocol to gRPC.
4. Set the URL, service, and method.
5. Send the call and read the response.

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

[Docs home](../README.md) · Previous: [gRPC streaming](grpc-streaming-testing.md) · Next: [gRPC testing in Cursor](grpc-testing-cursor.md)

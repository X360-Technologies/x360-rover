# gRPC testing in Cursor

X360 Rover tests gRPC APIs in Cursor with the same extension and YAML collections used in VS Code. Install the VSIX, open the collection, and send a gRPC request from the editor. Cursor can also run the call with x360-rover from the terminal.

## Steps

1. Install the X360 Rover VSIX in Cursor.
2. Open the collection folder.
3. Open a gRPC request and send it.
4. Or run `x360-rover run` from the Cursor terminal.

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
```

```bash
x360-rover run ./examples/protocols
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC client for VS Code](grpc-client-vscode.md) · Next: [grpcurl alternative](grpcurl-alternative.md)

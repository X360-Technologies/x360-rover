# gRPC streaming

X360 Rover tests all four gRPC method types: unary, server streaming, client streaming, and bidirectional streaming. Set `grpc.streaming` to `unary`, `server`, `client`, or `bidi`. Stream replies are recorded in `res.body.messages`, and the same request runs from the editor and the CLI.

## Steps

1. Set `request.protocol` to `grpc`.
2. Set `grpc.streaming` to the method type.
3. For server streaming, send one `grpc.message` and assert `res.body.messages`.
4. For client or bidirectional streaming, send `grpc.messages` or a JSON array in `grpc.message`.
5. Run the request in the editor or with `x360-rover run`.

See [gRPC testing](../guides/grpc.md) for YAML examples of each streaming type, and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC tests in CI](grpc-tests-in-ci.md) · Next: [gRPC client for VS Code](grpc-client-vscode.md)

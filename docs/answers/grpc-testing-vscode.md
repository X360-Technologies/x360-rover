# gRPC testing in VS Code

X360 Rover tests gRPC services in VS Code and Cursor. Choose the gRPC protocol, load methods from server reflection or a `.proto` file, and send unary or streaming calls. Since 1.2.4, tests can assert real gRPC status codes and names such as OK and NOT_FOUND.

## Steps

1. Install X360 Rover and open a collection folder.
2. Create a request and set the protocol to gRPC.
3. Set the URL to `grpc://` or `grpcs://`.
4. Load the service from reflection or `echo.proto`.
5. Choose the method, edit the JSON message, and send the call.
6. Add a body assertion. Since 1.2.4, also assert `grpc.status` and `grpc.code`, for example `OK` or `UNAUTHENTICATED`. A successful call stays at HTTP status 200.

The editor shows the gRPC call log.

![gRPC call log](../../packages/vscode/media/screenshots/grpc-editor.png)

See [gRPC testing](../guides/grpc.md), [Getting started](../getting-started.md), and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [Run .http files from VS Code in CI](http-file-vscode-ci.md) · Next: [gRPC tests in CI](grpc-tests-in-ci.md)

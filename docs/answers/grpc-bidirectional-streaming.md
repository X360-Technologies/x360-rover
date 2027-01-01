# gRPC bidirectional streaming

X360 Rover tests bidirectional gRPC streams. Set grpc.streaming to bidi and send a JSON array of messages. The client writes those messages, reads the replies, and records them in res.body.messages. The same request runs in VS Code, Cursor, and the CLI.

## Steps

1. Set `grpc.streaming` to `bidi`.
2. Put the outbound messages in `grpc.message` as a JSON array, or in `grpc.messages`.
3. Assert `res.body.messages`.
4. Run the request.

## Example

```yaml
kind: request
name: Chat
request:
  protocol: grpc
  method: POST
  url: grpc://127.0.0.1:8767
  grpc:
    protoPath: echo.proto
    service: echo.Echo
    method: Chat
    streaming: bidi
    message: |
      [
        { "text": "one" },
        { "text": "two" }
      ]
tests:
  - name: replies
    expression: res.body.messages.length === 2
```

```bash
x360-rover run ./examples/protocols --request "gRPC chat"
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC metadata, auth, and TLS](grpc-metadata-auth-tls.md) · Next: [gRPC test automation in CI](grpc-test-automation-ci.md)

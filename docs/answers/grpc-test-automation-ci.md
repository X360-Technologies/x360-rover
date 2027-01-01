# gRPC test automation in CI

X360 Rover automates gRPC tests in CI with the same YAML collection used in the editor. Run x360-rover with a JUnit reporter, and pass secrets from the pipeline environment. A failed gRPC call fails the job. Commercial CI/CD needs X360_LICENSE_KEY.

## Steps

1. Commit the collection and any `.proto` files.
2. Store `GRPC_TOKEN` and `X360_LICENSE_KEY` as CI secrets.
3. Run `x360-rover run` with `--reporter junit`.
4. Publish the JUnit report.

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
x360-rover run ./my-api --reporter junit --reporter html --out reports
```

See [gRPC testing](../guides/grpc.md) and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC bidirectional streaming](grpc-bidirectional-streaming.md) · Next: [Security and compliance](../security.md)

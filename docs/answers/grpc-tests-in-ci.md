# gRPC tests in CI

X360 Rover runs the same gRPC YAML requests in CI that you send from VS Code or Cursor. Use `x360-rover run` with a JUnit reporter. Pass metadata secrets and `X360_LICENSE_KEY` from the pipeline environment. A failed gRPC call fails the job.

## Steps

1. Commit the collection, including `.proto` files if the server does not offer reflection.
2. Store tokens as CI secrets. Reference them as `{{process.env.GRPC_TOKEN}}`.
3. Run the collection:

```bash
x360-rover run ./examples/protocols --reporter junit --out reports
```

4. Publish `reports` with the CI test reporter.
5. For TLS, pass `--cacert`. For mutual TLS, also pass `--cert` and `--key`, or `--pfx`. Prefer `X360_CLIENT_CERT_PASSPHRASE` for the PFX passphrase.

Commercial CI/CD needs a license key. See [CI/CD overview](../ci/overview.md), [gRPC testing](../guides/grpc.md), and the product page [https://x360aitech.com/rover/grpc-testing](https://x360aitech.com/rover/grpc-testing).

---

[Docs home](../README.md) · Previous: [gRPC testing in VS Code](grpc-testing-vscode.md) · Next: [gRPC streaming](grpc-streaming-testing.md)

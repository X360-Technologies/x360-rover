# Scripting with pm and bru

## Contents

- [Native scripts](#native-scripts)
- [Compatibility](#compatibility)
- [Sandbox limits](#sandbox-limits)
- [Related](#related)


X360 Rover runs Postman `pm.*` and Bruno `bru.*` scripts in imported collections. Native scripts use `scripts.pre` and `scripts.post`. The sandbox exposes `req`, `res`, `x360.setVar`, `test()`, and `expect()`.

## Native scripts

```yaml
scripts:
  pre: |
    x360.setVar("traceId", "demo")
  post: |
    test("status is 200", () => expect(res.status).to.equal(200))
```

## Compatibility

- Postman `pm.*` scripts from imported collections run as-is in QuickJS.
- Bruno `bru.*` scripts run as-is. `bru.setVar` can store objects and arrays. `expect(...).to.be.eql` works in imported Bruno tests.
- `.http` response handlers run in the same sandbox.
- gRPC scripts can read `res.grpc.status`, `grpc.status`, and `pm.response.grpc`. `pm.response.to.have.status("NOT_FOUND")` matches the status name. A successful gRPC call still has `res.status === 200`.

## Sandbox limits

Scripts cannot read files, start a process, or open a raw network connection. `pm.sendRequest` goes through the same TLS, redirect, SSRF, timeout, and redaction rules as a normal request, is logged, and is capped at 10 calls. Scripts have a time limit, a memory limit, and a stack limit. Console output is redacted.

A script failure reports `X360_SCRIPT`. See [Troubleshooting](../troubleshooting.md).

## Related

- [Import](import.md)
- [Security](../security.md)
- [Migrate from Postman](../migrate/postman.md)

---

[Docs home](../README.md) · Previous: [HTTP and REST files](http-files.md) · Next: [Authentication matrix](auth.md)

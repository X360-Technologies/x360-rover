# Run .http files from VS Code in CI

**Yes. Write `.http` or `.rest` files in VS Code, then run the same file in CI with `x360-rover`.**

In the editor, open the file and use Send Request. In CI:

```bash
x360-rover run ./api.http --env ci --reporter junit --out reports
```

X360 Rover 1.2 supports variables, request names, response handlers, and request chaining in these files.

See [HTTP files](../guides/http-files.md), [REST Client comparison](../compare/rest-client.md), and [CI/CD](../ci/overview.md).

---

[Docs home](../README.md) · Previous: [API collections in git](git-api-collections.md) · Next: [gRPC testing in VS Code](grpc-testing-vscode.md)

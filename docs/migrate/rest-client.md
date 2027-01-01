# Migrate from REST Client

## Contents

- [Related](#related)


You can keep existing `.http` and `.rest` files. X360 Rover highlights them, sends requests in the editor, and runs the same files from the CLI.

```bash
x360-rover run ./api.http --env local
```

If you want git-friendly YAML collections, paste curl or rewrite requests as `*.x360.yaml`. Variables, request names, response handlers, and chaining from 1.2 `.http` support are documented in [HTTP files](../guides/http-files.md).

REST Client by Huachao Mao is the Marketplace extension `humao.rest-client`. See the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=humao.rest-client) and [X360 Rover vs REST Client](../compare/rest-client.md).

## Related

- [Run .http files in CI](../answers/http-file-vscode-ci.md)
- [HTTP files](../guides/http-files.md)

---

[Docs home](../README.md) · Previous: [Migrate from Thunder Client](thunder-client.md) · Next: [Compare X360 Rover](../compare/index.md)

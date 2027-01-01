---
title: HTTP and REST files
description: X360 Rover runs REST Client and JetBrains .http and .rest files in VS Code, Cursor, and CI, including variables, request names, handlers, and chaining.
---

X360 Rover runs `.http` and `.rest` files used by REST Client and JetBrains HTTP Client. You can send a request in the editor and run the same file from the CLI.

## Editor

`.http` and `.rest` files have syntax highlighting and snippets. Use **Send Request** or **X360 Rover: Send HTTP File**.

![HTTP file with Send Request in the dark theme](/screenshots/http-dark.webp)

![HTTP file highlighting in the light theme](/screenshots/http-light.webp)

## CLI

```bash
x360-rover run ./api.http --env local
x360-rover run ./api.rest --reporter junit --out reports
```

Supported in 1.2.x: variables, request names, response handlers, and request chaining. A request line keeps spaces in the URL and ignores a trailing HTTP version.

Private values in `http-client.private.env.json` are treated as secrets and are not copied into temporary YAML.

## CI

```yaml
- run: npx @x360ai/rover run ./api.http --env ci --reporter junit --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
```

See [Run .http files in CI](/answers/http-file-vscode-ci/) and [CI/CD](/ci/overview/).

## Workspace trust

If the workspace is not trusted, X360 Rover does not run `.http` files.

## Related

- [Migrate from REST Client](/migrate/rest-client/)
- [X360 Rover vs REST Client](/compare/rest-client/)

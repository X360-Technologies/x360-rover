# Bruno alternative for VS Code

## Contents

- [What you get in VS Code](#what-you-get-in-vs-code)
- [Try it](#try-it)


**Yes. X360 Rover is a Bruno alternative for VS Code.** It keeps collections in your repository as YAML, runs them in the VS Code and Cursor editor, and uses the `x360-rover` CLI for CI.

Bruno is a git-native desktop client with the `bru` CLI ([usebruno.com](https://www.usebruno.com/)). X360 Rover is a different product: the editor UI is a VS Code extension, and the file format is `*.x360.yaml`.

## What you get in VS Code

- Collections tree, request editor, environments, mocks
- Import from Bruno, Postman, Insomnia, OpenAPI, and curl
- The same files run with `x360-rover run`

## Try it

```bash
x360-rover import bruno ./bruno-collection ./api
x360-rover run ./api --env local
```

Read [X360 Rover vs Bruno](../compare/bruno.md) and [Migrate from Bruno](../migrate/bruno.md).

---

[Docs home](../README.md) · Previous: [X360 Rover vs REST Client](../compare/rest-client.md) · Next: [Run Postman collections in CI](run-postman-collections-in-ci.md)

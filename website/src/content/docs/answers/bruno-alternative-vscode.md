---
title: Bruno alternative for VS Code
description: X360 Rover is a Bruno alternative that runs in VS Code and Cursor. Collections stay in git as YAML and run from the x360-rover CLI.
faq:
  - question: Is there a Bruno alternative for VS Code?
    answer: X360 Rover is a VS Code and Cursor extension that stores API collections as YAML files in git and runs them from the editor or the x360-rover CLI.
  - question: Can X360 Rover import Bruno collections?
    answer: Yes. Run x360-rover import bruno with the Bruno collection directory. bru scripts run in the X360 Rover sandbox.
---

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

Read [X360 Rover vs Bruno](/compare/bruno/) and [Migrate from Bruno](/migrate/bruno/).

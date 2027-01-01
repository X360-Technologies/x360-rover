# X360 Rover vs Bruno

## Contents

- [Public facts about Bruno](#public-facts-about-bruno)
- [Public facts about X360 Rover](#public-facts-about-x360-rover)
- [When each tool fits](#when-each-tool-fits)


Bruno and X360 Rover both keep API collections as files in a repository. They are different products with different licenses and editors.

## Public facts about Bruno

- Bruno describes itself as a git-native API client. Collections are plain-text files. See [usebruno.com](https://www.usebruno.com/).
- Bruno’s GitHub license file is MIT. See [usebruno/bruno license.md](https://github.com/usebruno/bruno/blob/main/license.md).
- Bruno documents REST, GraphQL, gRPC, and WebSocket. See [Bruno API client](https://www.usebruno.com/product/api-client).
- Bruno’s public API client page lists gRPC streaming and reflection. X360 Rover also tests gRPC, including unary and streaming calls, from VS Code, Cursor, and the CLI. See [gRPC testing](../guides/grpc.md).
- The Bruno CLI installs with `npm install -g @usebruno/cli` and runs `bru run`. See [Bruno CLI](https://docs.usebruno.com/bru-cli/overview).

## Public facts about X360 Rover

- X360 Rover is a VS Code and Cursor extension plus the `x360-rover` CLI.
- Collections are YAML (`x360.collection.yaml`, `*.x360.yaml`).
- Bruno collections import into X360 Rover. `bru.*` scripts run in the sandbox.
- License: [Source-Available License v1.0](../licensing.md), not MIT. Local use is free. Commercial CI/CD needs a paid license.

## When each tool fits

Choose Bruno if you want Bruno’s desktop app, MIT license, and `bru` CLI.

Choose X360 Rover if you want to author and run collections inside VS Code or Cursor, keep YAML in git, and drive CI with `x360-rover`.

See [Bruno alternative for VS Code](../answers/bruno-alternative-vscode.md) and [Migrate from Bruno](../migrate/bruno.md).

---

[Docs home](../README.md) · Previous: [X360 Rover vs Postman](postman.md) · Next: [X360 Rover vs Insomnia](insomnia.md)

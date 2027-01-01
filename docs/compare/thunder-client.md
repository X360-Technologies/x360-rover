# X360 Rover vs Thunder Client

## Contents

- [Public facts about Thunder Client](#public-facts-about-thunder-client)
- [Public facts about X360 Rover](#public-facts-about-x360-rover)
- [When each tool fits](#when-each-tool-fits)


Thunder Client and X360 Rover both run inside VS Code. They differ in file format, licensing, and CI runner.

## Public facts about Thunder Client

- Thunder Client is a REST API client for VS Code and JetBrains. Marketplace id `rangav.vscode-thunder-client`. See the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=rangav.vscode-thunder-client).
- The [pricing page](https://www.thunderclient.com/pricing) lists Free, Starter, Business, and Enterprise plans. The Free plan lists the extension, CLI and CI/CD, WebSocket/SSE/gRPC, and a collection runner limit of 50 per user per month, with no CI/CD collection-run limit. Starter adds scripting, request chaining, data-driven testing, and Git Sync.
- Thunder Client’s public pricing page lists gRPC on the Free plan. X360 Rover tests gRPC from YAML files that the CLI can run in CI. See [gRPC testing](../guides/grpc.md).
- Thunder Client’s v3.0.0 note says a free account is required for the Free plan. See [Improved Free Plan](https://github.com/thunderclient/thunder-client-support/discussions/1772).

## Public facts about X360 Rover

- Collections are YAML files in git. No X360 Rover account is required.
- Local runs never need a license key. Commercial CI/CD needs `X360_LICENSE_KEY`.
- Scripting, mocks, contract tests, and the CLI ship with the product. There is no published per-seat price on this site.

## When each tool fits

Choose Thunder Client if you want that extension’s UI and current Thunder Client plans.

Choose X360 Rover if you want collections as reviewable YAML, secret names only in environment files, and `x360-rover` in CI.

See [Migrate from Thunder Client](../migrate/thunder-client.md).

---

[Docs home](../README.md) · Previous: [X360 Rover vs Insomnia](insomnia.md) · Next: [X360 Rover vs REST Client](rest-client.md)

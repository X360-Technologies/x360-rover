# X360 Rover vs REST Client

## Contents

- [Public facts about REST Client](#public-facts-about-rest-client)
- [Public facts about X360 Rover](#public-facts-about-x360-rover)
- [When each tool fits](#when-each-tool-fits)


REST Client and X360 Rover can both send requests from `.http` files in VS Code. X360 Rover also provides YAML collections, a collection runner, and the `x360-rover` CLI.

## Public facts about REST Client

- REST Client by Huachao Mao sends HTTP requests from `.http` or `.rest` files in VS Code. Marketplace id `humao.rest-client`. See the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=humao.rest-client) and [GitHub repository](https://github.com/Huachao/vscode-restclient).
- The GitHub repository is MIT licensed.
- A community continuation, REST Client CE (`vscode-restclient.restclient`), documents that the original extension’s last listed release was 0.25.1 in June 2022. See [REST Client CE](https://marketplace.visualstudio.com/items?itemName=vscode-restclient.restclient).

## Public facts about X360 Rover

- Runs `.http` / `.rest` files in the editor and with `x360-rover run ./api.http`.
- Also stores collections as YAML, with environments, reporters, mocks, and contract tests.
- License: source-available, not MIT.

## When each tool fits

Choose REST Client if you only need to send `.http` requests in the editor.

Choose X360 Rover if you want those files in CI, plus YAML collections, assertions, and reporters.

See [HTTP files](../guides/http-files.md) and [Run .http files in CI](../answers/http-file-vscode-ci.md).

---

[Docs home](../README.md) · Previous: [X360 Rover vs Thunder Client](thunder-client.md) · Next: [Bruno alternative for VS Code](../answers/bruno-alternative-vscode.md)

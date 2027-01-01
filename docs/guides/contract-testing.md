# OpenAPI contract testing

## Contents

- [CLI](#cli)
- [Editor](#editor)
- [Related](#related)


X360 Rover can validate collection runs against an OpenAPI document. Pass `--contract` on the CLI, or set `x360.contract` in VS Code.

## CLI

```bash
x360-rover run ./my-api --env ci --contract ./openapi.yaml --reporter junit --out reports
```

Contract checks follow chained `$ref` schemas, stop on `$ref` cycles, and enforce `anyOf`, exclusive `oneOf`, string formats, and discriminators. Formats checked include email, uuid, uri, date, date-time, ipv4, and ipv6.

## Editor

Set **X360 Rover › Contract** to the OpenAPI file. Failures appear as diagnostics in the Problems panel. Ask Copilot can help fix a contract failure.

![Contract diagnostics in the Problems panel in the dark theme](../../packages/vscode/media/screenshots/contract-dark.png)

![Contract diagnostics in the light theme](../../packages/vscode/media/screenshots/contract-light.png)

## Related

- [Import OpenAPI](import.md)
- [Mocks](mocks.md)
- [CI/CD](../ci/overview.md)

---

[Docs home](../README.md) · Previous: [Mock servers](mocks.md) · Next: [Protocols](protocols.md)

---
title: OpenAPI contract testing
description: X360 Rover validates requests and responses against an OpenAPI spec with --contract and reports undocumented fields and schema failures.
---

X360 Rover can validate collection runs against an OpenAPI document. Pass `--contract` on the CLI, or set `x360.contract` in VS Code.

## CLI

```bash
x360-rover run ./my-api --env ci --contract ./openapi.yaml --reporter junit --out reports
```

Contract checks follow chained `$ref` schemas, stop on `$ref` cycles, and enforce `anyOf`, exclusive `oneOf`, string formats, and discriminators. Formats checked include email, uuid, uri, date, date-time, ipv4, and ipv6.

## Editor

Set **X360 Rover › Contract** to the OpenAPI file. Failures appear as diagnostics in the Problems panel. Ask Copilot can help fix a contract failure.

![Contract diagnostics in the Problems panel in the dark theme](/screenshots/contract-dark.webp)

![Contract diagnostics in the light theme](/screenshots/contract-light.webp)

## Related

- [Import OpenAPI](/guides/import/)
- [Mocks](/guides/mocks/)
- [CI/CD](/ci/overview/)

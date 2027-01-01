# Reporters

## Contents

- [Related](#related)


X360 Rover can emit one or more reporters from a single run.

```bash
x360-rover run ./my-api --env ci \
  --reporter console --reporter json --reporter junit --reporter html \
  --out reports
```

| Reporter | Output |
| --- | --- |
| `console` | Human-readable pass/fail summary (default). gRPC lines include the status name and code. |
| `json` | Machine-readable results, including `response.grpc` |
| `junit` | JUnit XML for CI test publishers. A gRPC test name includes the status, such as `Say [gRPC NOT_FOUND (5)]`. |
| `html` | HTML report |

`--out` sets the report directory (default `reports`). Secret values are masked in every reporter.

Exit code is `1` when a request or assertion fails and `2` when a CI license check fails.

The repository includes `schemas/junit.xsd` for JUnit validation.

## Related

- [CI/CD overview](../ci/overview.md)
- [CLI reference](../cli.md)

---

[Docs home](../README.md) · Previous: [Data-driven runs](data-driven.md) · Next: [Import collections](import.md)

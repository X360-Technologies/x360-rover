---
title: Reporters
description: X360 Rover writes console, JSON, JUnit, and HTML reports. Secret values are masked in every reporter.
---

X360 Rover can emit one or more reporters from a single run.

```bash
x360-rover run ./my-api --env ci \
  --reporter console --reporter json --reporter junit --reporter html \
  --out reports
```

| Reporter | Output |
| --- | --- |
| `console` | Human-readable pass/fail summary (default) |
| `json` | Machine-readable results |
| `junit` | JUnit XML for CI test publishers |
| `html` | HTML report |

`--out` sets the report directory (default `reports`). Secret values are masked in every reporter.

Exit code is `1` when a request or assertion fails and `2` when a CI license check fails.

The repository includes `schemas/junit.xsd` for JUnit validation.

## Related

- [CI/CD overview](/ci/overview/)
- [CLI reference](/cli/)

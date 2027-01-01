---
title: Data-driven runs
description: Run an X360 Rover collection once per CSV or JSON row with --iteration-data, and extract values between requests.
---

X360 Rover can repeat a collection for each row in a CSV or JSON file.

```bash
x360-rover run ./my-api --iteration-data rows.csv --env ci
x360-rover run ./my-api --iteration-data rows.json --reporter junit --out reports
```

Each row supplies variables for that iteration. Combine with `--bail`, `--retry`, and reporters.

## Extract and chain

A request can extract a value for later requests:

```yaml
extract:
  - name: firstPostId
    from: body
    path: $[0].id
```

`--parallel 1` keeps chaining sequential. Higher `--parallel` values run workers in parallel.

## Related

- [CLI reference](/cli/)
- [Reporters](/guides/reporters/)
- [Collections](/guides/collections/)

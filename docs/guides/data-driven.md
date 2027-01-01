# Data-driven runs

## Contents

- [Extract and chain](#extract-and-chain)
- [Related](#related)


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

- [CLI reference](../cli.md)
- [Reporters](reporters.md)
- [Collections](collections.md)

---

[Docs home](../README.md) · Previous: [Protocols](protocols.md) · Next: [Reporters](reporters.md)

# GitHub Actions

## Contents

- [Related](#related)


Run an X360 Rover collection in GitHub Actions with Node 20 and secrets from the repository.

```yaml
name: API tests
on: [push, pull_request]
jobs:
  api:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
        env:
          X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
          API_TOKEN: ${{ secrets.API_TOKEN }}
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: x360-reports
          path: reports
```

Until `@x360ai/rover` is published, install from a clone or use the Docker image. See [Getting started](../getting-started.md) and [Docker](docker.md).

Fork pull requests do not receive repository secrets. Skip licensed CLI runs when `X360_LICENSE_KEY` is empty if that matches your policy.

## Related

- [CI/CD overview](overview.md)
- [Run Postman collections in CI](../answers/run-postman-collections-in-ci.md)

---

[Docs home](../README.md) · Previous: [CI/CD overview](overview.md) · Next: [GitLab CI](gitlab-ci.md)

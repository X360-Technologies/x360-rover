# Docker

## Contents

- [Related](#related)


The repository Dockerfile builds the `x360ai/rover` image. The entrypoint is the `x360-rover` CLI.

```bash
docker build -t x360ai/rover .
docker run --rm x360ai/rover --version
docker run --rm -v "$PWD:/work" -w /work \
  -e X360_LICENSE_KEY -e CI=true -e API_TOKEN \
  x360ai/rover run examples/jsonplaceholder --env ci --reporter junit --out reports
```

Mount the collection directory at `/work`. Pass secrets with `-e`. Commercial CI use still needs `X360_LICENSE_KEY`.

Until the image is published to a registry, build it from the repository.

## Related

- [CI/CD overview](overview.md)
- [Getting started](../getting-started.md)

---

[Docs home](../README.md) · Previous: [CircleCI](circleci.md) · Next: [CLI reference](../cli.md)

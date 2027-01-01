---
title: Docker
description: Build and run the x360ai/rover Docker image to execute X360 Rover collections in CI with mounted files and environment secrets.
---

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

- [CI/CD overview](/ci/overview/)
- [Getting started](/getting-started/)

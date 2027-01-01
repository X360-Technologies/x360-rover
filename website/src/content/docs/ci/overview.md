---
title: CI/CD overview
description: Run X360 Rover collections in CI with the x360-rover CLI, JUnit reports, and secrets from the pipeline environment. Commercial CI/CD needs a license key.
---

X360 Rover is built to run the same YAML collection locally and in CI. The CLI is the first-class runner. Secrets come from the pipeline environment, not from committed files.

## License in CI

Commercial CI/CD use requires a license key. Set `X360_LICENSE_KEY`. Local runs never need a key. For a short evaluation, set `X360_LICENSE_GRACE=eval` or pass `--license-grace` (prints a warning and continues).

CI detection looks for variables such as `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `TF_BUILD`, `JENKINS_URL`, and `BITBUCKET_BUILD_NUMBER`. A failed license check exits with code `2`.

See [Licensing](/licensing/).

## Typical command

```bash
npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
```

Pass secrets as environment variables:

```bash
API_TOKEN="$API_TOKEN" X360_LICENSE_KEY="$X360_LICENSE_KEY" \
  x360-rover run ./api --env ci --reporter junit --out reports
```

## Pipeline guides

- [GitHub Actions](/ci/github-actions/)
- [GitLab CI](/ci/gitlab-ci/)
- [Azure Pipelines](/ci/azure-pipelines/)
- [Jenkins](/ci/jenkins/)
- [Bitbucket Pipelines](/ci/bitbucket/)
- [CircleCI](/ci/circleci/)
- [Docker](/ci/docker/)

## Reports and exit codes

- `0` success
- `1` request or assertion failure
- `2` CI license check failure

Publish the JUnit file with your CI test reporter. See [Reporters](/guides/reporters/).

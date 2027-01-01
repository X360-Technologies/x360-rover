# Bitbucket Pipelines

```yaml
image: node:20

pipelines:
  default:
    - step:
        name: API tests
        script:
          - npx @x360ai/rover run ./api --env ci --reporter junit --out reports
        artifacts:
          - reports/**
```

Add `X360_LICENSE_KEY` and `API_TOKEN` as secured repository variables. Bitbucket sets `BITBUCKET_BUILD_NUMBER`, which the CLI treats as CI. See [CI/CD overview](overview.md) and [Licensing](../licensing.md).

---

[Docs home](../README.md) · Previous: [Jenkins](jenkins.md) · Next: [CircleCI](circleci.md)

# GitLab CI

```yaml
api-tests:
  image: node:20
  script:
    - npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
  variables:
    X360_LICENSE_KEY: $X360_LICENSE_KEY
    API_TOKEN: $API_TOKEN
  artifacts:
    when: always
    paths:
      - reports
    reports:
      junit: reports/x360-junit.xml
```

Store `X360_LICENSE_KEY` and API secrets as masked CI/CD variables. See [CI/CD overview](overview.md).

---

[Docs home](../README.md) · Previous: [GitHub Actions](github-actions.md) · Next: [Azure Pipelines](azure-pipelines.md)

---
title: GitLab CI
description: Copy-paste GitLab CI job that runs X360 Rover with Node 20, JUnit artifacts, and CI secrets.
---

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

Store `X360_LICENSE_KEY` and API secrets as masked CI/CD variables. See [CI/CD overview](/ci/overview/).

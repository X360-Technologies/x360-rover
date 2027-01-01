---
title: CircleCI
description: Copy-paste CircleCI job that runs X360 Rover on Node 20 and stores JUnit and HTML reports.
---

```yaml
version: 2.1
jobs:
  api-tests:
    docker:
      - image: cimg/node:20.18
    steps:
      - checkout
      - run:
          name: Run X360 Rover
          command: npx @x360ai/rover run ./api --env ci --reporter junit --reporter html --out reports
      - store_test_results:
          path: reports
      - store_artifacts:
          path: reports
workflows:
  api:
    jobs:
      - api-tests
```

Set `X360_LICENSE_KEY` and `API_TOKEN` as project environment variables. See [CI/CD overview](/ci/overview/).

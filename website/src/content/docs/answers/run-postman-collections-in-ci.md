---
title: Run Postman collections in CI
description: Import a Postman collection into X360 Rover and run it in CI with x360-rover, JUnit reports, and secrets from the pipeline environment.
faq:
  - question: How do I run Postman collections in CI without Newman?
    answer: Import the Postman collection v2.1 with x360-rover import postman, then run x360-rover run in the pipeline with --reporter junit. Commercial CI use needs X360_LICENSE_KEY.
---

**Import the Postman collection, then run `x360-rover` in CI.** X360 Rover does not execute Postman JSON directly. It converts collection v2.1 into YAML and runs that YAML.

```bash
x360-rover import postman ./collection.json ./api
x360-rover import postman-env ./environment.json ./api
x360-rover run ./api --env ci --reporter junit --out reports
```

GitHub Actions example:

```yaml
- run: npx @x360ai/rover run ./api --env ci --reporter junit --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
    API_TOKEN: ${{ secrets.API_TOKEN }}
```

Postman’s own CI options are Newman and the Postman CLI ([Postman docs](https://learning.postman.com/docs/reference/newman-cli/migrate-to-postman-cli)). Use those if you want to keep Postman JSON as the source of truth.

Commercial CI/CD use of X360 Rover needs a license key. See [Licensing](/licensing/) and [GitHub Actions](/ci/github-actions/).

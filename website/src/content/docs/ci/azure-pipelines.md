---
title: Azure Pipelines
description: Copy-paste Azure Pipelines step that runs X360 Rover and publishes JUnit results.
---

```yaml
trigger:
  - main
  - develop

pool:
  vmImage: ubuntu-latest

steps:
  - task: NodeTool@0
    inputs:
      versionSpec: "20.x"
  - script: npx @x360ai/rover run ./api --env ci --reporter junit --out reports
    env:
      X360_LICENSE_KEY: $(X360_LICENSE_KEY)
      API_TOKEN: $(API_TOKEN)
  - task: PublishTestResults@2
    condition: always()
    inputs:
      testResultsFormat: JUnit
      testResultsFiles: reports/x360-junit.xml
```

Define `X360_LICENSE_KEY` and `API_TOKEN` as secret pipeline variables. See [CI/CD overview](/ci/overview/).

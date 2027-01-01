# Jenkins

```groovy
pipeline {
  agent any
  environment {
    X360_LICENSE_KEY = credentials('x360-license-key')
    API_TOKEN = credentials('api-token')
  }
  stages {
    stage('API tests') {
      steps {
        sh 'npx @x360ai/rover run ./api --env ci --reporter junit --out reports'
      }
    }
  }
  post {
    always {
      junit 'reports/x360-junit.xml'
      archiveArtifacts artifacts: 'reports/**', allowEmptyArchive: true
    }
  }
}
```

A shorter form used in the repository README:

```groovy
withEnv(["X360_LICENSE_KEY=${X360_LICENSE_KEY}", "API_TOKEN=${API_TOKEN}"]) {
  sh 'npx @x360ai/rover run ./api --env ci --reporter junit --out reports'
}
```

See [CI/CD overview](overview.md).

---

[Docs home](../README.md) · Previous: [Azure Pipelines](azure-pipelines.md) · Next: [Bitbucket Pipelines](bitbucket.md)

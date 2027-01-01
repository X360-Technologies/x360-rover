# X360 Rover documentation

X360 Rover is a VS Code and Cursor extension plus the `x360-rover` CLI (alias `x360`) for API testing. Collections live in git as YAML. The product page is [https://x360aitech.com/rover](https://x360aitech.com/rover). Publisher: X360 AI Tech, legal name X360 Technologies Limited.

> [!NOTE]
> These pages are the documentation. Read them on GitHub. The company site links here from the product page.

## Contents

- [Start here](#start-here)
- [Guides](#guides)
- [CI/CD](#cicd)
- [Reference](#reference)
- [Migrate and compare](#migrate-and-compare)
- [Answers](#answers)
- [Repository notes](#repository-notes)

## Start here

- [Getting started](getting-started.md) — install and run a collection in about five minutes
- [FAQ](faq.md)
- [Licensing](licensing.md)
- [Changelog](changelog.md)
- [Troubleshooting](troubleshooting.md)

![Collections tree and request editor](../packages/vscode/media/screenshots/tree-and-editor.png)

## Guides

- [Collections](guides/collections.md)
- [Workflows](guides/workflows.md)
- [Environments and secrets](guides/environments-secrets.md)
- [HTTP and REST files](guides/http-files.md)
- [Scripting with pm and bru](guides/scripting.md)
- [Authentication matrix](guides/auth.md)
- [Mock servers](guides/mocks.md)
- [OpenAPI contract testing](guides/contract-testing.md)
- [Protocols](guides/protocols.md)
- [gRPC testing](guides/grpc.md)
- [Data-driven runs](guides/data-driven.md)
- [Reporters](guides/reporters.md)
- [Import collections](guides/import.md)
- [Copilot, Cursor, and MCP](guides/assistants.md)

## CI/CD

- [CI/CD overview](ci/overview.md)
- [GitHub Actions](ci/github-actions.md)
- [GitLab CI](ci/gitlab-ci.md)
- [Azure Pipelines](ci/azure-pipelines.md)
- [Jenkins](ci/jenkins.md)
- [Bitbucket Pipelines](ci/bitbucket.md)
- [CircleCI](ci/circleci.md)
- [Docker](ci/docker.md)

## Reference

- [CLI reference](cli.md)
- [YAML and file format](reference/yaml.md)
- [Editor and runtime config](reference/config.md)
- [File format notes](file-format.md)
- [Import notes](import.md)
- [Authentication notes](AUTH.md)

## Migrate and compare

- [Migrate from Postman](migrate/postman.md)
- [Migrate from Bruno](migrate/bruno.md)
- [Migrate from Insomnia](migrate/insomnia.md)
- [Migrate from Thunder Client](migrate/thunder-client.md)
- [Migrate from REST Client](migrate/rest-client.md)
- [Compare X360 Rover](compare/index.md)

## Answers

- [Bruno alternative for VS Code](answers/bruno-alternative-vscode.md)
- [Run Postman collections in CI](answers/run-postman-collections-in-ci.md)
- [API testing in Cursor](answers/api-testing-in-cursor.md)
- [API workflow testing](answers/api-workflow-testing.md)
- [API collections in git](answers/git-api-collections.md)
- [Run .http files from VS Code in CI](answers/http-file-vscode-ci.md)
- [gRPC testing in VS Code](answers/grpc-testing-vscode.md)
- [gRPC tests in CI](answers/grpc-tests-in-ci.md)
- [gRPC streaming](answers/grpc-streaming-testing.md)
- [gRPC client for VS Code](answers/grpc-client-vscode.md)
- [gRPC testing in Cursor](answers/grpc-testing-cursor.md)
- [grpcurl alternative](answers/grpcurl-alternative.md)
- [Test a gRPC API](answers/test-grpc-api.md)
- [gRPC server reflection](answers/grpc-server-reflection.md)
- [gRPC proto file testing](answers/grpc-proto-file-testing.md)
- [gRPC metadata, auth, and TLS](answers/grpc-metadata-auth-tls.md)
- [gRPC bidirectional streaming](answers/grpc-bidirectional-streaming.md)
- [gRPC test automation in CI](answers/grpc-test-automation-ci.md)

## Repository notes

These files stay in `docs/` as the source notes for the guides above.

- [Security](SECURITY.md) and [security guide](security.md)
- [Security for enterprises](SECURITY_FOR_ENTERPRISES.md)
- [Compliance notes](COMPLIANCE.md)
- [AI assistants](AI_ASSISTANTS.md)
- [Architecture](ARCHITECTURE.md)
- [Compatibility matrix](COMPATIBILITY.md)
- [Troubleshooting catalog](TROUBLESHOOTING.md)
- [Threat model](THREAT_MODEL.md)
- [1.2 test report](TEST_REPORT_1.2.md)
- [UX checklist](UX_CHECKLIST.md)
- [Marketing copy for the product page](marketing/rover-page-content.md)

```mermaid
flowchart LR
  Editor[VS Code and Cursor] --> Files[YAML collections in git]
  CLI[x360-rover CLI] --> Files
  Files --> CI[CI/CD reporters]
```

Next: [Getting started](getting-started.md)

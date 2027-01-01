# Editor and runtime config

## Contents

- [VS Code settings](#vs-code-settings)
- [Environment variables](#environment-variables)
- [Files](#files)
- [Related](#related)


X360 Rover is configured with VS Code settings, environment variables, and files in the collection. There is no required cloud account.

## VS Code settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `x360.clientCert` | empty | Path to a PFX or P12 client certificate. Passphrase comes from SecretStorage or `X360_CLIENT_CERT_PASSPHRASE`. |
| `x360.clientCertFile` | empty | Path to a PEM client certificate for HTTP and gRPC mTLS. |
| `x360.clientKeyFile` | empty | Path to the PEM private key for `x360.clientCertFile`. |
| `x360.caFile` | empty | Path to a custom CA certificate. |
| `x360.contract` | empty | OpenAPI file used to validate responses. Empty skips contract checks. |
| `x360.timeoutMs` | `30000` | Default request timeout in milliseconds. |
| `x360.history` | `true` | Write a redacted run history to `.x360/history.jsonl`. |

JSON Schema validation is registered for `x360.collection.yaml`, `*.x360.yaml`, and `environments/*.yaml`.

## Environment variables

| Variable | Meaning |
| --- | --- |
| `X360_LICENSE_KEY` | CI license key |
| `X360_LICENSE_GRACE` | Set to `eval` for evaluation grace |
| `X360_CLIENT_CERT_PASSPHRASE` | PFX/P12 passphrase |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | Proxy settings |
| `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `TF_BUILD`, `JENKINS_URL`, `BITBUCKET_BUILD_NUMBER` | CI detection |

Request secrets are ordinary environment variables referenced as `{{process.env.NAME}}` or `{{secret:NAME}}`.

## Files

| File | Role |
| --- | --- |
| `x360.collection.yaml` | Collection |
| `*.x360.yaml` | Request |
| `x360.folder.yaml` | Folder defaults |
| `environments/*.yaml` | Environments |
| `x360.globals.yaml` | Global variables |
| `.env` | Local secrets (gitignore this file) |
| `.x360/history.jsonl` | Optional redacted history |

## Related

- [CLI reference](../cli.md)
- [YAML reference](yaml.md)
- [Licensing](../licensing.md)

---

[Docs home](../README.md) · Previous: [YAML and file format reference](yaml.md) · Next: [Migrate from Postman](../migrate/postman.md)

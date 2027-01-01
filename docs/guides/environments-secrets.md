# Environments and secrets

## Contents

- [Environment file](#environment-file)
- [How to pass a secret](#how-to-pass-a-secret)
- [Variable precedence](#variable-precedence)
- [Environments manager](#environments-manager)
- [Related](#related)


X360 Rover keeps secret values out of collection files. Environment YAML stores secret **names**. Values come from the OS environment, a gitignored `.env` file, `--env-var`, or the editor secret store.

## Environment file

```yaml
kind: environment
name: ci
variables:
  baseUrl: https://jsonplaceholder.typicode.com
secrets:
  - API_TOKEN
```

Optional `entries` rows add description and enabled state. Secret values are never written to YAML.

## How to pass a secret

- `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}` in a request
- gitignored `.env`
- `--env-var API_TOKEN=...` at run time
- **X360 Rover: Store Secret** in the editor

```bash
x360-rover run ./my-api --env ci --dotenv .env --env-var baseUrl=https://jsonplaceholder.typicode.com
```

Secret values are masked in console, JSON, JUnit, HTML, history, and assistant context.

## Variable precedence

Runtime, then request, folder, environment, collection, global, then `process.env`. Global variables live in `x360.globals.yaml`.

## Environments manager

The Environments view can create, duplicate, rename, delete, compare, and edit environments without opening the YAML.

![Environment editor in the dark theme](../../packages/vscode/media/screenshots/environment-editor-dark.png)

![Compare environments in the light theme](../../packages/vscode/media/screenshots/environment-compare-light.png)

From the CLI:

```bash
x360-rover env list ./my-api
x360-rover env create ./my-api staging
x360-rover env set ./my-api staging baseUrl https://api.example.com
x360-rover env set ./my-api staging API_TOKEN --secret
x360-rover env show ./my-api staging
```

`env show` masks secrets.

## Related

- [CI/CD overview](../ci/overview.md)
- [Security](../security.md)
- [YAML reference](../reference/yaml.md)

---

[Docs home](../README.md) · Previous: [Collections](collections.md) · Next: [HTTP and REST files](http-files.md)

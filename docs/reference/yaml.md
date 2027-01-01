# YAML and file format reference

## Contents

- [Collection (`x360.collection.yaml`)](#collection-x360collectionyaml)
- [Folder (`x360.folder.yaml`)](#folder-x360folderyaml)
- [Request (`*.x360.yaml`)](#request-x360yaml)
- [Environment (`environments/*.yaml`)](#environment-environmentsyaml)
- [Related](#related)


X360 Rover collections are YAML. This page follows the JSON schemas in `packages/core/schemas/` and [docs/file-format.md](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/file-format.md).

Schema ids:

- Collection: `https://x360aitech.com/schemas/x360-collection.json`
- Request: `https://x360aitech.com/schemas/x360-request.json`
- Environment: `https://x360aitech.com/schemas/x360-environment.json`

## Collection (`x360.collection.yaml`)

Required: `kind: collection`, `name`, `version: 1`.

| Field | Type | Notes |
| --- | --- | --- |
| `baseUrl` | string | Often `{{baseUrl}}` |
| `docs` | string | Optional description |
| `variables` | object of strings | Collection variables |
| `headers` | list | Default headers |
| `auth` | object | Default auth |
| `scripts.pre` / `scripts.post` | string | Collection scripts |

## Folder (`x360.folder.yaml`)

Folders are directories. An optional `x360.folder.yaml` can hold folder headers, auth, and scripts. Inheritance order is collection, then folder, then request.

## Request (`*.x360.yaml`)

Required: `kind: request`, `name`, `request.method`, `request.url`.

| Field | Values |
| --- | --- |
| `seq` | number |
| `tags` | string list |
| `enabled` | boolean |
| `docs` | string |
| `request.protocol` | `http` (default), `websocket`, `sse`, `grpc` |
| `request.method` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` |
| `request.timeoutMs` | number |
| `request.params` / `headers` | `{ name, value, enabled, description }` |
| `request.auth.type` | `none`, `inherit`, `bearer`, `basic`, `digest`, `apikey`, `oauth1`, `oauth2`, `aws`, `azure`, `azure-storage`, `google`, `hawk`, `edgegrid`, `ntlm`, `negotiate`, `jwt`, `asap`, `cookie`, `custom` |
| `request.body.type` | `none`, `json`, `form`, `multipart`, `raw`, `graphql` |
| `tests[]` | `name`, optional `expression` or `script` |
| `extract[]` | `name`, `from` (`body`, `header`, `status`), `path` or `header` |
| `scripts.pre` / `scripts.post` | string |

The Auth tab and runtime support more auth fields than the published request schema enum lists. See the [auth matrix](../guides/auth.md).

WebSocket: `messages`, `waitMs`. SSE: `maxEvents`, `waitMs`. gRPC: `protoPath`, `service`, `method`, `message`, `messages`, `streaming`, `useReflection`. A gRPC response keeps `status: 200` on success and stores `grpc.code`, `grpc.status`, `grpc.message`, and `grpc.trailers`. See [gRPC](../guides/grpc.md).

Variables use `{{name}}`. Secrets use `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}`.

## Environment (`environments/*.yaml`)

Required: `kind: environment`, `name`.

| Field | Notes |
| --- | --- |
| `variables` | Non-secret values |
| `secrets` | Secret **names** only |
| `entries` | Rows with `name`, `value`, `secret`, `description`, `enabled` |

## Related

- [Collections](../guides/collections.md)
- [Config reference](config.md)
- [Auth](../guides/auth.md)

---

[Docs home](../README.md) · Previous: [CLI reference](../cli.md) · Next: [Editor and runtime config](config.md)

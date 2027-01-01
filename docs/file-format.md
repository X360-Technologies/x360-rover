[Docs home](README.md)

# X360 Rover file format

Collections live in the user's repository. The format is YAML, one request per file, so diffs stay reviewable and Copilot or Cursor can author files directly.

JSON Schema files:

- `packages/core/schemas/collection.schema.json`
- `packages/core/schemas/request.schema.json`
- `packages/core/schemas/environment.schema.json`

## Layout

```
my-api/
  x360.collection.yaml
  environments/
    local.yaml
    ci.yaml
  posts/
    x360.folder.yaml
    01-list-posts.x360.yaml
```

## Collection

```yaml
kind: collection
name: JSONPlaceholder
version: 1
baseUrl: "{{baseUrl}}"
headers:
  - name: Accept
    value: application/json
```

## Protocols

Set `request.protocol` to `websocket`, `sse`, or `grpc`. HTTP is the default.

```yaml
request:
  protocol: websocket
  method: GET
  url: wss://echo.websocket.org
  websocket:
    messages: ["hello"]
    waitMs: 5000
```

gRPC needs `grpc.service` and `grpc.method`, plus `grpc.protoPath` or `grpc.useReflection: true`. `grpc.streaming` is `unary`, `server`, `client`, or `bidi`. Client and bidirectional calls send `grpc.messages`, or a JSON array in `grpc.message`.

The request editor has a protocol selector. WebSocket shows a message list and a message log. SSE shows the event stream. gRPC loads services and methods from the proto file or reflection and fills a JSON template for the selected method.

## Request

```yaml
kind: request
name: List posts
seq: 1
tags: [smoke]
request:
  method: GET
  url: /posts
  params:
    - name: _limit
      value: "5"
  auth:
    type: none
  body:
    type: none
tests:
  - name: status is 200
    expression: res.status === 200
extract:
  - name: firstPostId
    from: body
    path: $[0].id
```

Auth types: `none`, `inherit`, `bearer`, `basic`, `apikey`, `oauth2` (client credentials).

Body types: `none`, `json`, `form`, `multipart`, `raw`, `graphql`.

Variables use `{{name}}`. Secrets use `{{process.env.API_TOKEN}}` or `{{secret:API_TOKEN}}`.

## Environment

```yaml
kind: environment
name: ci
variables:
  baseUrl: https://jsonplaceholder.typicode.com
secrets:
  - API_TOKEN
```

Secret values come from the OS environment, a gitignored `.env` file, `--env-var`, or the editor secret store. The environment file stores the secret name only. Optional `entries` rows add description and enabled state. Secret values are never written to YAML.

Variable precedence is runtime, then request, folder, environment, collection, global, then `process.env`. Global variables live in `x360.globals.yaml`.

The Environments view can create, duplicate, rename, delete, and edit environments without opening the YAML. `x360-rover env list|create|set|unset|show` does the same from the command line. `env show` masks secrets.

## Scripts

`scripts.pre` runs before the request. `scripts.post` runs after. The sandbox exposes `req`, `res`, `x360.setVar`, `test()`, and `expect()`.

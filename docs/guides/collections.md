# Collections

## Contents

- [Layout](#layout)
- [Collection file](#collection-file)
- [Request file](#request-file)
- [Run a collection, folder, or request](#run-a-collection-folder-or-request)
- [Schemas](#schemas)
- [Related](#related)


An X360 Rover collection is a directory with `x360.collection.yaml`. Each request is a `*.x360.yaml` file so git diffs stay reviewable and editors can author files directly.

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

Create a starter collection with `x360-rover init my-api`, or use **X360 Rover: New Collection** in the editor.

## Collection file

```yaml
kind: collection
name: JSONPlaceholder
version: 1
baseUrl: "{{baseUrl}}"
headers:
  - name: Accept
    value: application/json
```

## Request file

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

`seq` orders requests. `tags` filter a run: `x360-rover run ./my-api --tag smoke`.

## Run a collection, folder, or request

```bash
x360-rover run ./my-api --env local
x360-rover run ./my-api --folder posts --tag smoke
x360-rover run ./my-api --request "List posts"
```

In VS Code, open the request from the Collections view and send it, or run the whole collection.

![Collections tree and request editor](../../packages/vscode/media/screenshots/tree-and-editor.png)

![Collection run results](../../packages/vscode/media/screenshots/collection-results.png)

## Schemas

JSON Schema files validate the YAML in the editor:

- `packages/core/schemas/collection.schema.json`
- `packages/core/schemas/request.schema.json`
- `packages/core/schemas/environment.schema.json`

See the [YAML reference](../reference/yaml.md).

## Related

- [Environments and secrets](environments-secrets.md)
- [Import](import.md)
- [File format in the repository](https://github.com/X360-Technologies/x360-rover/blob/develop/docs/file-format.md)

---

[Docs home](../README.md) · Previous: [Getting started](../getting-started.md) · Next: [Environments and secrets](environments-secrets.md)

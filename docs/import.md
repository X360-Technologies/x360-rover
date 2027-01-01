[Docs home](README.md)

# Import guide

```bash
x360-rover import bruno ./my-bruno-collection ./x360-from-bruno
x360-rover import postman ./collection.json ./x360-from-postman
x360-rover import postman-env ./environment.json ./x360-from-postman
x360-rover import openapi ./openapi.yaml ./x360-from-openapi
```

- **Bruno:** reads `bruno.json`, `.bru` requests, and `environments/*.bru`. Secret vars become environment `secrets` names.
- **Postman:** collection v2.1 folders become directories. Secret environment values are stored as names only.
- **OpenAPI / Swagger:** 3.x `servers[0].url` or 2.0 `host`/`basePath` become `baseUrl`. Each operation becomes a request tagged by the first OpenAPI tag.

Imported collections are ordinary X360 Rover YAML and can be edited by hand, Copilot, or Cursor.

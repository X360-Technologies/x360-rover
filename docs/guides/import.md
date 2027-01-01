# Import collections

## Contents

- [What each importer does](#what-each-importer-does)
- [After import](#after-import)
- [Related](#related)


X360 Rover imports existing collections into ordinary YAML that you can edit by hand, with Copilot, or with Cursor.

```bash
x360-rover import bruno ./my-bruno-collection ./x360-from-bruno
x360-rover import postman ./collection.json ./x360-from-postman
x360-rover import postman-env ./environment.json ./x360-from-postman
x360-rover import insomnia ./insomnia.json ./x360-from-insomnia
x360-rover import openapi ./openapi.yaml ./x360-from-openapi
x360-rover import curl ./request.curl ./x360-from-curl
```

## What each importer does

- **Bruno:** reads `bruno.json`, `.bru` requests, and `environments/*.bru`. Secret vars become environment `secrets` names. `collection.bru` becomes collection headers.
- **Postman:** collection v2.1 folders become directories. Secret environment values are stored as names only. String headers, object-shaped auth, URLs without `raw`, and duplicate request names are accepted.
- **Insomnia:** v4 and v5 collections import. Duplicate request names are uniquified.
- **OpenAPI / Swagger:** 3.x `servers[0].url` or 2.0 `host`/`basePath` become `baseUrl`. Each operation becomes a request tagged by the first OpenAPI tag. Swagger 2 imports keep path parameter defaults, send body and form parameters, and map the implicit OAuth flow to a bearer token.
- **curl:** converts a curl command into a request file.

In the editor, use **X360 Rover: Import Collection** or **Paste curl**.

## After import

Review auth, required OpenAPI query values, and scripts. Then run:

```bash
x360-rover run ./x360-from-postman --env local
```

## Related

- [Migrate from Postman](../migrate/postman.md)
- [Migrate from Bruno](../migrate/bruno.md)
- [Migrate from Insomnia](../migrate/insomnia.md)
- [Scripting](scripting.md)

---

[Docs home](../README.md) · Previous: [Reporters](reporters.md) · Next: [Copilot, Cursor, and MCP](assistants.md)

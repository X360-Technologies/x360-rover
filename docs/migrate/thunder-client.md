# Migrate from Thunder Client

## Contents

- [Suggested path](#suggested-path)
- [Related](#related)


Thunder Client is a VS Code and JetBrains API client. X360 Rover does not ship a Thunder Client importer. Recreate requests as `*.x360.yaml` files, or export what you can to OpenAPI, Postman, or curl and import those.

## Suggested path

1. Export or copy each request as curl from Thunder Client if that command is available.
2. Import curl or OpenAPI:

```bash
x360-rover import curl ./request.curl ./x360-from-thunder
x360-rover import openapi ./openapi.yaml ./x360-from-thunder
```

3. Add environments and secret names. Run `x360-rover run ./x360-from-thunder --env local`.

Thunder Client’s current plans and feature matrix are on [thunderclient.com/pricing](https://www.thunderclient.com/pricing). See [X360 Rover vs Thunder Client](../compare/thunder-client.md).

## Related

- [Import](../guides/import.md)
- [Collections](../guides/collections.md)

---

[Docs home](../README.md) · Previous: [Migrate from Insomnia](insomnia.md) · Next: [Migrate from REST Client](rest-client.md)

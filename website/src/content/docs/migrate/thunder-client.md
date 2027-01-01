---
title: Migrate from Thunder Client
description: Move Thunder Client API tests into X360 Rover by exporting or rewriting requests as YAML collections that run in VS Code, Cursor, and CI.
---

Thunder Client is a VS Code and JetBrains API client. X360 Rover does not ship a Thunder Client importer. Recreate requests as `*.x360.yaml` files, or export what you can to OpenAPI, Postman, or curl and import those.

## Suggested path

1. Export or copy each request as curl from Thunder Client if that command is available.
2. Import curl or OpenAPI:

```bash
x360-rover import curl ./request.curl ./x360-from-thunder
x360-rover import openapi ./openapi.yaml ./x360-from-thunder
```

3. Add environments and secret names. Run `x360-rover run ./x360-from-thunder --env local`.

Thunder Client’s current plans and feature matrix are on [thunderclient.com/pricing](https://www.thunderclient.com/pricing). See [X360 Rover vs Thunder Client](/compare/thunder-client/).

## Related

- [Import](/guides/import/)
- [Collections](/guides/collections/)

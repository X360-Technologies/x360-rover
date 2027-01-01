# Migrate from Bruno

## Contents

- [Steps](#steps)
- [Related](#related)


Bruno stores collections as files in git. X360 Rover also stores collections as files, using `*.x360.yaml` instead of `.bru`.

## Steps

```bash
x360-rover import bruno ./my-bruno-collection ./x360-from-bruno
x360-rover run ./x360-from-bruno --env local
```

The importer reads `bruno.json`, `.bru` requests, and `environments/*.bru`. Secret vars become environment `secrets` names. `collection.bru` becomes collection headers.

Bruno `bru.*` scripts run as-is. Bruno import maps bearer and basic auth; set other types in the Auth tab.

Bruno’s own CLI is `bru` (`npm install -g @usebruno/cli`). See [Bruno CLI docs](https://docs.usebruno.com/bru-cli/overview) and [X360 Rover vs Bruno](../compare/bruno.md).

## Related

- [Bruno alternative for VS Code](../answers/bruno-alternative-vscode.md)
- [Import](../guides/import.md)

---

[Docs home](../README.md) · Previous: [Migrate from Postman](postman.md) · Next: [Migrate from Insomnia](insomnia.md)

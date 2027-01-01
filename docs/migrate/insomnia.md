# Migrate from Insomnia

## Contents

- [Related](#related)


```bash
x360-rover import insomnia ./insomnia.json ./x360-from-insomnia
x360-rover run ./x360-from-insomnia --env local
```

Insomnia v4 and v5 collections import. Duplicate request names are uniquified. Review auth and scripts after import.

Insomnia is an Apache-2.0 desktop client from Kong, with the Inso CLI for CI. See [Insomnia on GitHub](https://github.com/kong/insomnia), [Inso CLI](https://developer.konghq.com/inso-cli/), and [X360 Rover vs Insomnia](../compare/insomnia.md).

## Related

- [Import](../guides/import.md)
- [Getting started](../getting-started.md)

---

[Docs home](../README.md) · Previous: [Migrate from Bruno](bruno.md) · Next: [Migrate from Thunder Client](thunder-client.md)

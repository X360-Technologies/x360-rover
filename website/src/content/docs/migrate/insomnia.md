---
title: Migrate from Insomnia
description: Import Insomnia v4 or v5 collections into X360 Rover YAML and run them from the editor or the x360-rover CLI.
---

```bash
x360-rover import insomnia ./insomnia.json ./x360-from-insomnia
x360-rover run ./x360-from-insomnia --env local
```

Insomnia v4 and v5 collections import. Duplicate request names are uniquified. Review auth and scripts after import.

Insomnia is an Apache-2.0 desktop client from Kong, with the Inso CLI for CI. See [Insomnia on GitHub](https://github.com/kong/insomnia), [Inso CLI](https://developer.konghq.com/inso-cli/), and [X360 Rover vs Insomnia](/compare/insomnia/).

## Related

- [Import](/guides/import/)
- [Getting started](/getting-started/)

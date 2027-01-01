---
title: Migrate from Postman
description: Import a Postman collection v2.1 and environments into X360 Rover YAML, keep pm scripts, and run the collection from the CLI or CI.
---

To move from Postman to X360 Rover, export the collection as JSON (v2.1), import it, then run the YAML collection in the editor or CI.

## Steps

1. In Postman, export the collection (Collection v2.1) and any environments.
2. Import:

```bash
x360-rover import postman ./collection.json ./x360-from-postman
x360-rover import postman-env ./environment.json ./x360-from-postman
```

3. Review auth. Postman import maps bearer, basic, digest, API key, OAuth 1, OAuth 2, AWS v4, NTLM, and Hawk. Other types import as `none`.
4. Put secret values in the environment or `.env`. Imported secret environment values are stored as names only.
5. Run:

```bash
x360-rover run ./x360-from-postman --env local
```

Postman `pm.*` scripts run in the QuickJS sandbox. See [Scripting](/guides/scripting/).

Newman and the Postman CLI run Postman collections from the command line. X360 Rover runs the imported YAML with `x360-rover`. See [Postman docs on the Postman CLI](https://learning.postman.com/docs/reference/newman-cli/migrate-to-postman-cli) and [X360 Rover vs Postman](/compare/postman/).

## Related

- [Import](/guides/import/)
- [Run Postman collections in CI](/answers/run-postman-collections-in-ci/)

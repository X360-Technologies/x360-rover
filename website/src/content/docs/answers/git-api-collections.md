---
title: API collections in git
description: X360 Rover stores API collections as YAML files in git. Secret values stay in the environment or a gitignored .env file, not in the collection.
faq:
  - question: Is there a Postman alternative that keeps collections in git?
    answer: X360 Rover stores collections as YAML files in your repository. Secret values are not written to those files. The source is public under a source-available license, not an OSI open source license.
---

**X360 Rover keeps API collections in git as YAML.** One request is one `*.x360.yaml` file. Folders are directories. Environments store secret names only.

This is a source-available product, not OSI open source. See [Licensing](/licensing/). Do not describe X360 Rover as an open source Postman alternative without that license note.

```
my-api/
  x360.collection.yaml
  environments/local.yaml
  posts/01-list-posts.x360.yaml
```

Commit the YAML. Gitignore `.env` and `.x360/`. Run the same files locally and in CI with `x360-rover`.

See [Collections](/guides/collections/) and [Environments and secrets](/guides/environments-secrets/).

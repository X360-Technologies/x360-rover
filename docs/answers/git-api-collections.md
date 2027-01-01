# API collections in git

**X360 Rover keeps API collections in git as YAML.** One request is one `*.x360.yaml` file. Folders are directories. Environments store secret names only.

This is a source-available product, not OSI open source. See [Licensing](../licensing.md). Do not describe X360 Rover as an open source Postman alternative without that license note.

```
my-api/
  x360.collection.yaml
  environments/local.yaml
  posts/01-list-posts.x360.yaml
```

Commit the YAML. Gitignore `.env` and `.x360/`. Run the same files locally and in CI with `x360-rover`.

See [Collections](../guides/collections.md) and [Environments and secrets](../guides/environments-secrets.md).

---

[Docs home](../README.md) · Previous: [API testing in Cursor](api-testing-in-cursor.md) · Next: [Run .http files from VS Code in CI](http-file-vscode-ci.md)

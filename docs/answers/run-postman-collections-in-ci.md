# Run Postman collections in CI

**Import the Postman collection, then run `x360-rover` in CI.** X360 Rover does not execute Postman JSON directly. It converts collection v2.1 into YAML and runs that YAML.

```bash
x360-rover import postman ./collection.json ./api
x360-rover import postman-env ./environment.json ./api
x360-rover run ./api --env ci --reporter junit --out reports
```

GitHub Actions example:

```yaml
- run: npx @x360ai/rover run ./api --env ci --reporter junit --out reports
  env:
    X360_LICENSE_KEY: ${{ secrets.X360_LICENSE_KEY }}
    API_TOKEN: ${{ secrets.API_TOKEN }}
```

Postman’s own CI options are Newman and the Postman CLI ([Postman docs](https://learning.postman.com/docs/reference/newman-cli/migrate-to-postman-cli)). Use those if you want to keep Postman JSON as the source of truth.

Commercial CI/CD use of X360 Rover needs a license key. See [Licensing](../licensing.md) and [GitHub Actions](../ci/github-actions.md).

---

[Docs home](../README.md) · Previous: [Bruno alternative for VS Code](bruno-alternative-vscode.md) · Next: [API testing in Cursor](api-testing-in-cursor.md)

---
title: Run .http files from VS Code in CI
description: Author .http or .rest files in VS Code with X360 Rover and run the same files in CI with x360-rover run.
faq:
  - question: Can I run VS Code .http files in CI?
    answer: Yes. X360 Rover runs REST Client and JetBrains .http and .rest files with x360-rover run ./api.http. Commercial CI use needs X360_LICENSE_KEY.
---

**Yes. Write `.http` or `.rest` files in VS Code, then run the same file in CI with `x360-rover`.**

In the editor, open the file and use Send Request. In CI:

```bash
x360-rover run ./api.http --env ci --reporter junit --out reports
```

X360 Rover 1.2 supports variables, request names, response handlers, and request chaining in these files.

See [HTTP files](/guides/http-files/), [REST Client comparison](/compare/rest-client/), and [CI/CD](/ci/overview/).

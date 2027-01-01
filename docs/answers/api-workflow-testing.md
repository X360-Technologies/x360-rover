# API workflow testing

**Use an X360 Rover workflow to run API requests in order, pass extracted values forward, and clean up afterward.**

1. Put the requests in a collection.
2. Add `x360.workflow.yaml` with `steps` that name those request files.
3. Extract values such as a token or an id, and reference them as `{{token}}` in later steps.
4. Run `x360-rover run ./collection/x360.workflow.yaml`, or use **Run Workflow** in the Workflows view.

```yaml
kind: workflow
name: Login then read
steps:
  - name: Login
    request: login.x360.yaml
    extract:
      - name: token
        from: body
        path: $.token
  - name: Read
    request: read.x360.yaml
```

Use `poll` for an async job, `loop` for a list from a previous response, and `teardown` for cleanup. See [Workflows](../guides/workflows.md).

---

[Docs home](../README.md)

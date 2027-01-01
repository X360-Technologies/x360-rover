# Workflows

## Contents

- [Workflow file](#workflow-file)
- [Steps](#steps)
- [Run a workflow](#run-a-workflow)
- [Related](#related)

A workflow is a YAML file that runs existing requests, or inline requests, in order. Use it for a login, a CRUD lifecycle, or a job that must be polled.

## Workflow file

Save `x360.workflow.yaml` in a collection, or a file under `workflows/`.

```yaml
kind: workflow
name: Item lifecycle
failFast: true
maxSteps: 100
maxLoopIterations: 25
setup:
  - name: Login
    request: auth/login.x360.yaml
    extract:
      - name: token
        from: body
        path: $.token
steps:
  - name: Create
    request: items/create.x360.yaml
    vars:
      name: widget
    extract:
      - name: itemId
        from: body
        path: $.id
  - name: Poll
    request: jobs/status.x360.yaml
    poll:
      until: res.body.status === "done"
      timeoutMs: 10000
      intervalMs: 200
      backoff: 2
  - name: Archive
    when: vars.archive === "yes"
    request: items/archive.x360.yaml
teardown:
  - name: Delete
    request: items/delete.x360.yaml
```

`setup` runs first. `teardown` always runs, including after a failure. `failFast` stops the remaining steps when a step fails. Set it to `false` to continue.

## Steps

| Field | Meaning |
| --- | --- |
| `request` | Path of an existing `.x360.yaml` request |
| `inline` | A request object with `method` and `url` |
| `vars` | Variable overrides for this step |
| `extract` | Values passed to later steps |
| `tests` | Assertions for this step |
| `when` | Run the step only when the expression is true |
| `skip` | Skip the step when the expression is true |
| `poll` / `retryUntil` | Repeat until `until` matches, or the timeout expires |
| `loop` | Repeat the step for each item in `from` or `data` |

A script can branch with `pm.execution.setNextRequest("Step name")` or `bru.setNextRequest("Step name")`.

`maxSteps` counts request executions, including polls and loops. `maxLoopIterations` limits one loop. The defaults are 100 and 25.

`loop.data`, request paths, and iteration data must be relative paths inside the collection or workspace. Absolute paths, `..`, and symlinks that leave those roots are rejected.

`when`, `skip`, and `poll.until` run in the script sandbox. They need a trusted workspace. Poll `timeoutMs` is at most 10 minutes, `intervalMs` is at least 100, and `backoff` is between 1 and 10. The result shows the attempt count.

Workflows use the same runner as a normal request, so REST, GraphQL, SOAP, gRPC, WebSocket, and SSE requests work when the request file uses that protocol.

## Run a workflow

```bash
x360-rover run ./collection/x360.workflow.yaml --env local
x360-rover run ./collection --workflow "Item lifecycle" --reporter console --reporter junit
```

The exit code is `1` when a step fails. Extracted values in the report are masked when they contain secrets.

In VS Code or Cursor, open the **Workflows** view and run a workflow. The timeline shows each step, its status, duration, and extracted values. **Ask Copilot** is available on a failed step.

MCP tools `list_workflows` and `run_workflow`, and `@x360` chat, ask for confirmation once per workflow run and list the steps and hosts first. Call `run_workflow` without `confirm` to see that list, then call it again with `confirm: true`. AI tools see variable names, not secret values. Extracted secrets are masked in the timeline and in reports.

Postman import writes `x360.workflow.yaml` with the imported requests in order. Imported `setNextRequest` scripts keep working.

## Related

- [Collections](collections.md)
- [Scripting](scripting.md)
- [CLI](../cli.md)

---

[Docs home](../README.md)

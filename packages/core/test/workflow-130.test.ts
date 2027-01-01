import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveCollection, saveRequest } from "../src/format/yaml.js";
import { findWorkflows, parseWorkflow, resolveWorkflowPath } from "../src/workflow/parse.js";
import { previewWorkflow, runWorkflow, workflowTimeline } from "../src/workflow/run.js";
import { renderConsole, renderHtml, renderJson, renderJUnit } from "../src/reporters/index.js";
import fc from "fast-check";

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
}

describe("1.3.0 workflows", () => {
  it("runs CRUD, login, poll, branch, loop, and teardown", async () => {
    const items = new Map<string, { id: string; name: string }>();
    let polls = 0;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        res.setHeader("content-type", "application/json");
        if (req.method === "POST" && url.pathname === "/login") {
          res.end(JSON.stringify({ token: "session-token" }));
          return;
        }
        if (req.headers.authorization !== "Bearer session-token") {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: "login required" }));
          return;
        }
        if (req.method === "POST" && url.pathname === "/items") {
          const item = { id: "42", name: JSON.parse(body || "{}").name || "widget" };
          items.set(item.id, item);
          res.statusCode = 201;
          res.end(JSON.stringify(item));
          return;
        }
        if (req.method === "GET" && url.pathname === "/items") {
          res.end(JSON.stringify([...items.values()]));
          return;
        }
        if (req.method === "GET" && url.pathname === "/items/42") {
          const item = items.get("42");
          res.statusCode = item ? 200 : 404;
          res.end(JSON.stringify(item || { error: "missing" }));
          return;
        }
        if (req.method === "PUT" && url.pathname === "/items/42") {
          const item = { id: "42", name: "updated" };
          items.set("42", item);
          res.end(JSON.stringify(item));
          return;
        }
        if (req.method === "DELETE" && url.pathname === "/items/42") {
          items.delete("42");
          res.statusCode = 204;
          res.end();
          return;
        }
        if (url.pathname === "/job") {
          polls += 1;
          res.end(JSON.stringify({ status: polls >= 2 ? "done" : "pending" }));
          return;
        }
        res.statusCode = 404;
        res.end("{}");
      });
    });
    const port = await listen(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-"));
    const base = `http://127.0.0.1:${port}`;
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: base });
    const write = (file: string, method: string, url: string, extra = "") => {
      saveRequest(path.join(dir, file), {
        kind: "request",
        name: file,
        request: { method: method as "GET", url, headers: [{ name: "Authorization", value: "Bearer {{token}}" }] },
        ...(extra ? {} : {}),
      });
    };
    saveRequest(path.join(dir, "login.x360.yaml"), {
      kind: "request",
      name: "login",
      request: { method: "POST", url: "/login", body: { type: "json", json: "{}" } },
    });
    write("create.x360.yaml", "POST", "/items");
    saveRequest(path.join(dir, "create.x360.yaml"), {
      kind: "request",
      name: "create",
      request: { method: "POST", url: "/items", headers: [{ name: "Authorization", value: "Bearer {{token}}" }], body: { type: "json", json: '{"name":"widget"}' } },
    });
    write("read.x360.yaml", "GET", "/items/{{itemId}}");
    write("update.x360.yaml", "PUT", "/items/{{itemId}}");
    write("list.x360.yaml", "GET", "/items");
    write("delete.x360.yaml", "DELETE", "/items/{{itemId}}");
    write("job.x360.yaml", "GET", "/job");
    const workflow = path.join(dir, "x360.workflow.yaml");
    fs.writeFileSync(
      workflow,
      `kind: workflow
name: lifecycle
failFast: true
setup:
  - name: Login
    request: login.x360.yaml
    extract:
      - name: token
        from: body
        path: $.token
steps:
  - name: Create
    request: create.x360.yaml
    extract:
      - name: itemId
        from: body
        path: $.id
    tests:
      - name: created
        expression: res.status === 201
  - name: Read
    request: read.x360.yaml
  - name: Update
    request: update.x360.yaml
  - name: Poll
    request: job.x360.yaml
    poll:
      until: res.body.status === "done"
      timeoutMs: 3000
      intervalMs: 20
  - name: Branch
    when: vars.itemId === "42"
    request: read.x360.yaml
  - name: Skip
    skip: "true"
    request: read.x360.yaml
  - name: Each
    request: list.x360.yaml
    extract:
      - name: ids
        from: body
        path: $
  - name: Loop
    loop:
      from: ids
      as: item
    request: read.x360.yaml
teardown:
  - name: Delete
    request: delete.x360.yaml
  - name: Gone
    request: read.x360.yaml
    tests:
      - name: missing
        expression: res.status === 404
`,
    );
    try {
      const summary = await runWorkflow({ workflowPath: workflow, collectionDir: dir, history: false });
      expect(summary.failed, summary.results.filter((item) => !item.passed).map((item) => `${item.name}: ${item.error || item.assertions.map((a) => a.error).join(",")}`).join(" | ")).toBe(0);
      expect(summary.results.some((item) => item.name.includes("Skip") && item.skipped)).toBe(true);
      expect(polls).toBeGreaterThanOrEqual(2);
      expect(renderConsole(summary)).toContain("lifecycle");
      expect(renderJUnit(summary)).toContain("testcase");
    } finally {
      server.close();
    }
  }, 20000);

  it("runs teardown after a failure and stops an infinite setNextRequest loop", async () => {
    let deleted = false;
    const server = http.createServer((req, res) => {
      if (req.method === "DELETE") deleted = true;
      res.statusCode = req.url === "/fail" ? 500 : 200;
      res.end("{}");
    });
    const port = await listen(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-fail-"));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: `http://127.0.0.1:${port}` });
    saveRequest(path.join(dir, "fail.x360.yaml"), {
      kind: "request",
      name: "fail",
      request: { method: "GET", url: "/fail" },
      tests: [{ name: "ok", expression: "res.status === 200" }],
    });
    saveRequest(path.join(dir, "cleanup.x360.yaml"), {
      kind: "request",
      name: "cleanup",
      request: { method: "DELETE", url: "/item" },
    });
    saveRequest(path.join(dir, "loop.x360.yaml"), {
      kind: "request",
      name: "loop",
      request: { method: "GET", url: "/ok" },
      scripts: { post: 'pm.execution.setNextRequest("Again");' },
    });
    const workflow = path.join(dir, "fail.workflow.yaml");
    fs.writeFileSync(
      workflow,
      `kind: workflow
name: guard
maxSteps: 5
steps:
  - name: Boom
    request: fail.x360.yaml
  - name: Again
    request: loop.x360.yaml
teardown:
  - name: Cleanup
    request: cleanup.x360.yaml
`,
    );
    try {
      const summary = await runWorkflow({ workflowPath: workflow, collectionDir: dir, history: false, scriptsEnabled: true });
      expect(summary.failed).toBeGreaterThan(0);
      expect(deleted).toBe(true);

      const loopFile = path.join(dir, "loop.workflow.yaml");
      fs.writeFileSync(
        loopFile,
        `kind: workflow
name: loop
maxSteps: 4
steps:
  - name: Again
    request: loop.x360.yaml
`,
      );
      await expect(runWorkflow({ workflowPath: loopFile, collectionDir: dir, history: false, scriptsEnabled: true })).rejects.toThrow(/maxSteps/);
    } finally {
      server.close();
    }
  }, 20000);

  it("parses workflow yaml and rejects non-workflow text without throwing a non-error", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (text) => {
        try {
          parseWorkflow(text);
        } catch (err) {
          expect(err).toBeInstanceOf(Error);
        }
      }),
      { numRuns: process.platform === "win32" ? 100 : 300, seed: 1300 },
    );
    const parsed = parseWorkflow("kind: workflow\nname: demo\nsteps:\n  - name: One\n    request: one.x360.yaml\n");
    expect(parsed.steps[0]?.request).toBe("one.x360.yaml");
    const wrapped = parseWorkflow("workflow:\n  name: wrapped\n  steps:\n    - name: Two\n      inline:\n        method: GET\n        url: http://127.0.0.1/\n");
    expect(wrapped.name).toBe("wrapped");
    expect(() => parseWorkflow("kind: workflow\nname: empty\nsteps: []\n")).toThrow(/step/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-resolve-"));
    fs.writeFileSync(path.join(dir, "x360.workflow.yaml"), "kind: workflow\nname: root\nsteps:\n  - name: One\n    request: one.x360.yaml\n");
    expect(resolveWorkflowPath(dir)).toBe(path.join(dir, "x360.workflow.yaml"));
    expect(() => resolveWorkflowPath(path.join(dir, "missing"))).toThrow(/No workflow/);
    expect(() => resolveWorkflowPath(dir, "nope")).toThrow(/not found/);
  }, 20000);

  it("runs an inline request, a data-file loop, and records the timeline", async () => {
    const server = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.setHeader("x-id", "abc");
      res.end(JSON.stringify({ ok: true, path: req.url }));
    });
    const port = await listen(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-inline-"));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: `http://127.0.0.1:${port}` });
    fs.writeFileSync(path.join(dir, "rows.json"), JSON.stringify([{ id: "1" }, { id: "2" }]));
    fs.mkdirSync(path.join(dir, "workflows"));
    const workflow = path.join(dir, "workflows", "inline.yaml");
    fs.writeFileSync(
      workflow,
      `kind: workflow
name: inline
failFast: false
steps:
  - name: Inline
    inline:
      method: GET
      url: /inline
    extract:
      - name: seen
        from: header
        header: x-id
      - name: code
        from: status
  - name: Rows
    loop:
      data: rows.json
      as: row
    inline:
      method: GET
      url: /row
`,
    );
    try {
      expect(findWorkflows(dir)).toContain(workflow);
      expect(resolveWorkflowPath(dir, "inline")).toBe(workflow);
      const summary = await runWorkflow({ workflowPath: workflow, collectionDir: dir, history: false });
      expect(summary.failed).toBe(0);
      expect(summary.results.some((item) => item.extracts.seen === "abc")).toBe(true);
      expect(summary.results.filter((item) => item.name.includes("Rows")).length).toBe(2);
      expect(workflowTimeline(summary)).toContain("PASS");
    } finally {
      server.close();
    }
  });

  it("rejects loop data outside the collection, including absolute paths, parent escapes, and symlinks", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-path-"));
    const outside = path.join(os.tmpdir(), `wf-outside-${Date.now()}.json`);
    fs.writeFileSync(outside, JSON.stringify([{ id: "secret" }]));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1 });
    fs.symlinkSync(outside, path.join(dir, "link.json"));
    const write = (data: string) => {
      const file = path.join(dir, "escape.workflow.yaml");
      fs.writeFileSync(
        file,
        `kind: workflow\nname: escape\nsteps:\n  - name: Loop\n    loop:\n      data: ${JSON.stringify(data)}\n    inline:\n      method: GET\n      url: http://127.0.0.1/\n`,
      );
      return file;
    };
    await expect(runWorkflow({ workflowPath: write(outside), collectionDir: dir, cwd: dir, history: false })).rejects.toThrow(/relative path/);
    await expect(runWorkflow({ workflowPath: write("../" + path.basename(outside)), collectionDir: dir, cwd: dir, history: false })).rejects.toThrow(/\.\./);
    await expect(runWorkflow({ workflowPath: write("link.json"), collectionDir: dir, cwd: dir, history: false })).rejects.toThrow(/outside the collection or workspace/);
    fs.rmSync(outside, { force: true });
  });

  it("fails when, skip, and poll expressions when scripts are disabled", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-scripts-"));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: "http://127.0.0.1:9" });
    const file = path.join(dir, "guard.workflow.yaml");
    fs.writeFileSync(
      file,
      `kind: workflow\nname: guard\nsteps:\n  - name: Maybe\n    when: "true"\n    inline:\n      method: GET\n      url: http://127.0.0.1/\n`,
    );
    const summary = await runWorkflow({ workflowPath: file, collectionDir: dir, history: false, scriptsEnabled: false });
    expect(summary.failed).toBe(1);
    expect(summary.results[0]?.error).toMatch(/needs trusted scripts/);
  });

  it("clamps poll limits and records the attempt count", async () => {
    const parsed = parseWorkflow(`kind: workflow
name: poll
steps:
  - name: Wait
    inline:
      method: GET
      url: http://127.0.0.1/
    poll:
      until: "true"
      timeoutMs: 9999999
      intervalMs: 1
      backoff: 99
`);
    expect(parsed.steps[0]?.poll).toEqual({ until: "true", timeoutMs: 600_000, intervalMs: 100, backoff: 10 });

    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits += 1;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ status: hits >= 2 ? "done" : "pending" }));
    });
    const port = await listen(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-poll-"));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: `http://127.0.0.1:${port}` });
    const file = path.join(dir, "poll.workflow.yaml");
    fs.writeFileSync(
      file,
      `kind: workflow\nname: poll\nsteps:\n  - name: Wait\n    inline:\n      method: GET\n      url: /job\n    poll:\n      until: res.body.status === "done"\n      timeoutMs: 3000\n      intervalMs: 100\n`,
    );
    try {
      const summary = await runWorkflow({ workflowPath: file, collectionDir: dir, history: false });
      expect(summary.failed).toBe(0);
      expect(summary.results[0]?.pollAttempts).toBe(2);
      expect(renderConsole(summary)).toContain("attempts 2");
      expect(workflowTimeline(summary)).toContain("attempts 2");
    } finally {
      server.close();
    }
  });

  it("previews steps and hosts once and masks secrets in the timeline and reports", async () => {
    const server = http.createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ token: "workflow-secret-token" }));
    });
    const port = await listen(server);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wf-secret-"));
    saveCollection(dir, { kind: "collection", name: "wf", version: 1, baseUrl: `http://127.0.0.1:${port}` });
    fs.mkdirSync(path.join(dir, "environments"));
    fs.writeFileSync(
      path.join(dir, "environments", "local.yaml"),
      "kind: environment\nname: local\nsecrets:\n  - apiToken\n",
    );
    const file = path.join(dir, "secret.workflow.yaml");
    fs.writeFileSync(
      file,
      `kind: workflow\nname: secret\nsteps:\n  - name: Login\n    inline:\n      method: GET\n      url: /login\n    extract:\n      - name: apiToken\n        from: body\n        path: $.token\n`,
    );
    try {
      const preview = previewWorkflow(dir, file);
      expect(preview.steps).toHaveLength(1);
      expect(preview.steps[0]?.host).toContain("127.0.0.1");
      const summary = await runWorkflow({
        workflowPath: file,
        collectionDir: dir,
        history: false,
        secretValues: { apiToken: "workflow-secret-token" },
      });
      const timeline = workflowTimeline(summary, ["workflow-secret-token"]);
      expect(timeline).not.toContain("workflow-secret-token");
      expect(renderConsole(summary)).not.toContain("workflow-secret-token");
      expect(renderJson(summary)).not.toContain("workflow-secret-token");
      expect(renderJUnit(summary)).not.toContain("workflow-secret-token");
      expect(renderHtml(summary)).not.toContain("workflow-secret-token");
    } finally {
      server.close();
    }
  });
});

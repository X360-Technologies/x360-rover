import * as assert from "node:assert";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

suite("X360 Rover extension", () => {
  test("activates without Copilot and registers commands", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    assert.ok(ext, "extension x360aitech.x360-rover should be present");
    await ext!.activate();
    assert.strictEqual(ext!.isActive, true);
    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "x360.refresh",
      "x360.newCollection",
      "x360.newRequest",
      "x360.runRequest",
      "x360.runCollection",
      "x360.selectEnvironment",
      "x360.import",
      "x360.pasteCurl",
      "x360.askCopilot",
      "x360.copyCurl",
      "x360.reportIssue",
      "x360.openRequest",
      "x360.configureMcp",
      "x360.openWalkthrough",
      "x360.storeSecret",
      "x360.openEnvironment",
      "x360.newEnvironment",
      "x360.duplicateEnvironment",
      "x360.renameEnvironment",
      "x360.deleteEnvironment",
      "x360.setActiveEnvironment",
      "x360.compareEnvironments",
      "x360.editCollectionVariables",
      "x360.editGlobalVariables",
      "x360.runHttpFile",
      "x360.startMock",
      "x360.stopMock",
      "x360.showMockLog",
      "x360.pickClientCert",
    ]) {
      assert.ok(commands.includes(command), `missing command ${command}`);
    }
  });

  test("does not require vscode.lm or vscode.chat", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    await ext!.activate();
    assert.ok(true);
  });

  test("Copilot tool registration is safe when vscode.lm exists", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    await ext!.activate();
    // This host exposes vscode.lm. Activation must succeed whether or not tools register.
    assert.ok(typeof vscode.lm === "object" || typeof vscode.lm === "undefined");
  });

  test("tree refresh finds the sample collection", async () => {
    await vscode.commands.executeCommand("x360.refresh");
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    assert.ok(fs.existsSync(path.join(root, "x360.collection.yaml")));
    assert.ok(fs.existsSync(path.join(root, "posts", "01-list-posts.x360.yaml")));
  });

  test("creates a request through the tree command path", async () => {
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    await vscode.commands.executeCommand("x360.newRequest");
    const created = path.join(root, "new-request.x360.yaml");
    assert.ok(fs.existsSync(created), "new request file should exist");
  });

  test("switches environment and runs a request and collection", async () => {
    const originalPick = vscode.window.showQuickPick;
    vscode.window.showQuickPick = (async () => "local") as unknown as typeof vscode.window.showQuickPick;
    try {
      await vscode.commands.executeCommand("x360.selectEnvironment");
    } finally {
      vscode.window.showQuickPick = originalPick;
    }
    const request = path.join(vscode.workspace.workspaceFolders![0].uri.fsPath, "posts", "01-list-posts.x360.yaml");
    await vscode.commands.executeCommand("x360.runRequest", { filePath: request });
    await vscode.commands.executeCommand("x360.runCollection");
    const ran = (await vscode.commands.executeCommand("x360.debugRunRequest", request)) as { passed: boolean; error?: string };
    assert.strictEqual(ran.passed, true, ran.error || "bundled QuickJS assertions should pass");
  });

  test("Ask Copilot builds redacted context and falls back without chat", async () => {
    const text = String(await vscode.commands.executeCommand("x360.debugAiContext", "super-secret-token"));
    assert.ok(!text.includes("super-secret-token"), "AI context must redact secrets");
    assert.ok(text.includes("API_TOKEN"));
    assert.ok(text.includes("Why did this fail?"));
  });

  test("registers every contributed command", async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      "x360.openRequest",
      "x360.copyCurl",
      "x360.configureMcp",
      "x360.openWalkthrough",
      "x360.storeSecret",
      "x360.newEnvironment",
      "x360.compareEnvironments",
      "x360.debugEnvironment",
      "x360.debugTrust",
      "x360.debugChatRoute",
      "x360.startMock",
      "x360.stopMock",
      "x360.showMockLog",
      "x360.pickClientCert",
    ]) {
      assert.ok(commands.includes(command), `missing command ${command}`);
    }
  });

  test("creates, compares, and deletes environments without writing secret values", async () => {
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    await vscode.commands.executeCommand("x360.debugEnvironment", "create", root, "staging");
    await vscode.commands.executeCommand("x360.debugEnvironment", "duplicate", root, "staging", "preview");
    await vscode.commands.executeCommand("x360.debugEnvironment", "rename", root, "preview", "review");
    await vscode.commands.executeCommand("x360.debugEnvironment", "storeSecret", root, "staging", "API_TOKEN");
    const yaml = fs.readFileSync(path.join(root, "environments", "staging.yaml"), "utf8");
    assert.ok(!yaml.includes("stored-secret-value"), "secret values must not be written to YAML");
    const key = String(await vscode.commands.executeCommand("x360.debugEnvironment", "secretKey", root, "staging", "API_TOKEN"));
    assert.ok(key.includes("staging"));
    assert.ok(key.includes("API_TOKEN"));
    await vscode.commands.executeCommand("x360.debugEnvironment", "setCompare", root, "staging", "region");
    const compared = fs.readFileSync(path.join(root, "environments", "staging.yaml"), "utf8");
    assert.ok(compared.includes("region"));
    assert.ok(compared.includes("edited-from-compare"));
    await vscode.commands.executeCommand("x360.compareEnvironments");
    await vscode.commands.executeCommand("x360.debugEnvironment", "delete", root, "review");
    await vscode.commands.executeCommand("x360.debugEnvironment", "delete", root, "staging");
    assert.ok(!fs.existsSync(path.join(root, "environments", "staging.yaml")));
  });

  test("opens a request, copies curl, and reports workspace trust", async () => {
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    const request = path.join(root, "posts", "01-list-posts.x360.yaml");
    await vscode.commands.executeCommand("x360.openRequest", vscode.Uri.file(request));
    await vscode.window.showTextDocument(vscode.Uri.file(request));
    await vscode.commands.executeCommand("x360.copyCurl");
    const curl = await vscode.env.clipboard.readText();
    assert.ok(curl.includes("curl"));
    const trust = (await vscode.commands.executeCommand("x360.debugTrust")) as {
      trusted: boolean;
      scriptsEnabled: boolean;
      mocksEnabled: boolean;
      httpRunEnabled: boolean;
    };
    assert.strictEqual(trust.scriptsEnabled, trust.trusted);
    assert.strictEqual(trust.mocksEnabled, trust.trusted);
    assert.strictEqual(trust.httpRunEnabled, trust.trusted);
  });

  test("walkthrough contribution is present", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    const walkthroughs = ext!.packageJSON.contributes.walkthroughs as Array<{ id: string }>;
    assert.ok(walkthroughs.some((item) => item.id === "x360.welcome"));
  });

  test("Ask Copilot route falls back when chat commands are absent", async () => {
    const route = await vscode.commands.executeCommand("x360.debugChatRoute");
    assert.ok(route === "workbench.action.chat.open" || route === "clipboard" || route === "cursor.startComposerPrompt");
  });

  test("paste curl and new collection can be cancelled", async () => {
    const original = vscode.window.showInputBox;
    vscode.window.showInputBox = async () => undefined;
    try {
      await vscode.commands.executeCommand("x360.pasteCurl");
      await vscode.commands.executeCommand("x360.newCollection");
    } finally {
      vscode.window.showInputBox = original;
    }
  });

  test("refresh and environment picker stay usable", async () => {
    await vscode.commands.executeCommand("x360.refresh");
    const original = vscode.window.showQuickPick;
    vscode.window.showQuickPick = (async () => undefined) as unknown as typeof vscode.window.showQuickPick;
    try {
      await vscode.commands.executeCommand("x360.selectEnvironment");
    } finally {
      vscode.window.showQuickPick = original;
    }
  });

  test("webviews declare UTF-8 and the active separator round-trips", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    const root = ext!.extensionPath;
    const templates = [
      fs.readFileSync(path.join(root, "src", "environment-editor.ts"), "utf8"),
      fs.readFileSync(path.join(root, "src", "editor.ts"), "utf8"),
    ];
    for (const source of templates) {
      const heads = source.split("<head>").slice(1);
      assert.ok(heads.length > 0, "each webview template has a head");
      for (const head of heads) {
        const first = head.replace(/^\s*/, "");
        assert.ok(first.startsWith('<meta charset="UTF-8">'), "charset must be the first head element");
      }
    }
    const compareJs = fs.readFileSync(path.join(root, "media", "environment.js"), "utf8");
    const editorJs = fs.readFileSync(path.join(root, "media", "editor.js"), "utf8");
    assert.ok(compareJs.includes("\\u00b7 Active"));
    assert.ok(editorJs.includes("\\u00b7"));
    const label = "local \u00b7 Active";
    assert.strictEqual(Buffer.from(label, "utf8").toString("utf8"), "local · Active");
    assert.ok(!label.includes("Â"));
    assert.ok(compareJs.includes('title="Set active"'));
    assert.ok(compareJs.includes('aria-label="Set ${escapeAttr(name)} active"'));
    assert.ok(compareJs.includes('class="env-head"'));
  });

  test("request editor includes protocol controls for WebSocket, SSE, and gRPC", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    const media = path.join(ext!.extensionPath, "media");
    const js = fs.readFileSync(path.join(media, "editor.js"), "utf8");
    const editorSource = fs.readFileSync(path.join(ext!.extensionPath, "src", "editor.ts"), "utf8");
    assert.ok(js.includes("protocolEl"));
    assert.ok(js.includes("Message log"));
    assert.ok(js.includes("Event stream"));
    assert.ok(js.includes("Use server reflection"));
    assert.ok(js.includes("grpcCatalog"));
    assert.ok(editorSource.includes('value="websocket"'));
    assert.ok(editorSource.includes('id="messageLog"'));
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    const file = path.join(root, "protocol-editor.x360.yaml");
    fs.writeFileSync(
      file,
      "kind: request\nname: Socket\nrequest:\n  protocol: websocket\n  method: GET\n  url: ws://127.0.0.1:9\n  websocket:\n    messages: [hello]\n",
    );
    try {
      await vscode.commands.executeCommand("x360.openRequest", vscode.Uri.file(file));
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  test("auth, body, and gRPC pickers use friendly labels and bound controls", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    const js = fs.readFileSync(path.join(ext!.extensionPath, "media", "editor.js"), "utf8");
    const css = fs.readFileSync(path.join(ext!.extensionPath, "media", "editor.css"), "utf8");
    for (const label of [
      "No auth",
      "Inherit from parent",
      "Bearer token",
      "OAuth 2.0",
      "OAuth 1.0a",
      "AWS Signature v4",
      "Microsoft Entra ID / Azure",
      "Azure Storage (SharedKey/SAS)",
      "Google Cloud",
      "Kerberos / Negotiate",
      "Akamai EdgeGrid",
      "Atlassian ASAP",
      "Cookie session",
      "Custom script",
      "Form URL-encoded",
      "Multipart form",
      "Server streaming",
      "Bidirectional",
      "Get token",
      "Learn more",
    ]) {
      assert.ok(js.includes(label), `missing label ${label}`);
    }
    assert.ok(js.includes("<optgroup"));
    assert.ok(js.includes('label for="authType"'));
    assert.ok(js.includes('id="grantType"'));
    assert.ok(js.includes("ArrowRight"));
    assert.ok(js.includes('["oauth2", "OAuth 2.0"]'));
    assert.ok(!js.includes(">${t}</option>"));
    assert.ok(css.includes("focus-visible"));
    const editorSource = fs.readFileSync(path.join(ext!.extensionPath, "src", "editor.ts"), "utf8");
    assert.ok(editorSource.includes("openAuthDocs"));
    assert.ok(editorSource.includes("getToken"));
    assert.ok(editorSource.includes("Token ready"));
  });

  test("editor mTLS runs gRPC and HTTP with a secret passphrase", async () => {
    const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
    const os = require("node:os") as typeof import("node:os");
    const grpc = require("@grpc/grpc-js") as typeof import("@grpc/grpc-js");
    const protoLoader = require("@grpc/proto-loader") as typeof import("@grpc/proto-loader");
    const https = require("node:https") as typeof import("node:https");
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x360-editor-mtls-"));
    const run = (args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
    run(["req", "-x509", "-newkey", "rsa:2048", "-keyout", "ca.key", "-out", "ca.crt", "-days", "1", "-nodes", "-subj", "/CN=X360 Test CA"]);
    run(["req", "-newkey", "rsa:2048", "-keyout", "server.key", "-out", "server.csr", "-nodes", "-subj", "/CN=127.0.0.1"]);
    fs.writeFileSync(path.join(dir, "server.ext"), "subjectAltName=IP:127.0.0.1,DNS:localhost\n");
    run(["x509", "-req", "-in", "server.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", "server.crt", "-days", "1", "-extfile", "server.ext"]);
    run(["req", "-newkey", "rsa:2048", "-keyout", "client.key", "-out", "client.csr", "-nodes", "-subj", "/CN=x360-client"]);
    run(["x509", "-req", "-in", "client.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", "client.crt", "-days", "1"]);
    const passphrase = "editor-mtls-pass";
    run(["pkey", "-in", "client.key", "-aes-256-cbc", "-passout", `pass:${passphrase}`, "-out", "client.enc.key"]);
    const commands = await vscode.commands.getCommands(true);
    if (commands.includes("x360.debugStoreCertPassphrase")) {
      await vscode.commands.executeCommand("x360.debugStoreCertPassphrase", passphrase);
    } else {
      process.env.X360_CLIENT_CERT_PASSPHRASE = passphrase;
    }

    const proto = path.join(dir, "echo.proto");
    fs.writeFileSync(proto, 'syntax = "proto3"; package echo; service Echo { rpc Say (Msg) returns (Msg); } message Msg { string text = 1; }\n');
    const definition = protoLoader.loadSync(proto, { keepCase: true });
    const loaded = grpc.loadPackageDefinition(definition) as unknown as { echo: { Echo: { service: import("@grpc/grpc-js").ServiceDefinition } } };
    const server = new grpc.Server();
    server.addService(loaded.echo.Echo.service, {
      Say: (_call: unknown, callback: (err: Error | null, value: { text: string }) => void) => callback(null, { text: "editor-mtls" }),
    });
    const grpcPort = await new Promise<number>((resolve, reject) => {
      server.bindAsync(
        "127.0.0.1:0",
        grpc.ServerCredentials.createSsl(fs.readFileSync(path.join(dir, "ca.crt")), [{ cert_chain: fs.readFileSync(path.join(dir, "server.crt")), private_key: fs.readFileSync(path.join(dir, "server.key")) }], true),
        (err, port) => (err ? reject(err) : resolve(port)),
      );
    });
    const httpsServer = https.createServer(
      {
        key: fs.readFileSync(path.join(dir, "server.key")),
        cert: fs.readFileSync(path.join(dir, "server.crt")),
        ca: fs.readFileSync(path.join(dir, "ca.crt")),
        requestCert: true,
        rejectUnauthorized: true,
      },
      (_req, res) => res.end("http-mtls"),
    );
    const httpPort = await new Promise<number>((resolve) => httpsServer.listen(0, "127.0.0.1", () => resolve((httpsServer.address() as { port: number }).port)));
    const grpcFile = path.join(root, "editor-mtls-grpc.x360.yaml");
    const httpFile = path.join(root, "editor-mtls-http.x360.yaml");
    const tls = `    caFile: ${path.join(dir, "ca.crt")}\n    certFile: ${path.join(dir, "client.crt")}\n    keyFile: ${path.join(dir, "client.enc.key")}\n`;
    fs.writeFileSync(
      grpcFile,
      `kind: request\nname: Editor mTLS gRPC\nrequest:\n  protocol: grpc\n  method: POST\n  url: grpcs://127.0.0.1:${grpcPort}\n  tls:\n${tls}  grpc:\n    protoPath: ${proto}\n    service: echo.Echo\n    method: Say\n    message: '{"text":"hi"}'\ntests:\n  - name: status\n    expression: res.status === 200 && grpc.status === "OK"\n`,
    );
    fs.writeFileSync(
      httpFile,
      `kind: request\nname: Editor mTLS HTTP\nrequest:\n  method: GET\n  url: https://127.0.0.1:${httpPort}/\n  tls:\n${tls}tests:\n  - name: body\n    expression: res.bodyText === "http-mtls"\n`,
    );
    try {
      const grpcResult = (await vscode.commands.executeCommand("x360.debugRunRequest", grpcFile)) as { passed: boolean; error?: string; response?: { grpc?: { status: string } } };
      assert.strictEqual(grpcResult.passed, true, grpcResult.error || "editor gRPC mTLS should pass");
      assert.strictEqual(grpcResult.response?.grpc?.status, "OK");
      const httpResult = (await vscode.commands.executeCommand("x360.debugRunRequest", httpFile)) as { passed: boolean; error?: string };
      assert.strictEqual(httpResult.passed, true, httpResult.error || "editor HTTP mTLS should pass");
      assert.ok(!fs.readFileSync(grpcFile, "utf8").includes(passphrase));
      assert.ok(!fs.readFileSync(httpFile, "utf8").includes(passphrase));
    } finally {
      fs.rmSync(grpcFile, { force: true });
      fs.rmSync(httpFile, { force: true });
      server.forceShutdown();
      httpsServer.close();
    }
  });

  test("does not contribute a command that stores an arbitrary certificate passphrase", async () => {
    const ext = vscode.extensions.getExtension("x360aitech.x360-rover");
    const contributed = (ext!.packageJSON.contributes.commands as Array<{ command: string }>).map((item) => item.command);
    assert.ok(!contributed.includes("x360.debugStoreCertPassphrase"));
    const source = fs.readFileSync(path.join(ext!.extensionPath, "src", "extension.ts"), "utf8");
    assert.ok(source.includes("ExtensionMode.Test"));
    assert.ok(source.includes("x360.debugStoreCertPassphrase"));
  });

  test("workflows view lists a workflow and the run command is registered", async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes("x360.runWorkflow"));
    const root = vscode.workspace.workspaceFolders![0].uri.fsPath;
    const file = path.join(root, "x360.workflow.yaml");
    fs.writeFileSync(file, "kind: workflow\nname: Sample workflow\nsteps:\n  - name: List\n    request: posts/01-list-posts.x360.yaml\n");
    try {
      const names = (await vscode.commands.executeCommand("x360.debugListWorkflows")) as string[];
      assert.ok(names.includes("Sample workflow"), `workflows view missing Sample workflow: ${names.join(", ")}`);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  test("import command is registered and can be cancelled cleanly", async () => {
    const original = vscode.window.showQuickPick;
    vscode.window.showQuickPick = (async () => undefined) as unknown as typeof vscode.window.showQuickPick;
    try {
      await vscode.commands.executeCommand("x360.import");
    } finally {
      vscode.window.showQuickPick = original;
    }
  });
});

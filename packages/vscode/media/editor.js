const vscode = acquireVsCodeApi();
const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
let state = null;
let tab = "params";
let lastResult = null;

const protocolEl = document.getElementById("protocol");
const methodEl = document.getElementById("method");
const urlEl = document.getElementById("url");
const panelEl = document.getElementById("panel");
const statusEl = document.getElementById("status");
const bodyEl = document.getElementById("responseBody");
const logEl = document.getElementById("messageLog");
const responseTitleEl = document.getElementById("responseTitle");
let grpcCatalog = [];
const timelineEl = document.getElementById("timeline");
const warnEl = document.getElementById("varWarn");
const searchEl = document.getElementById("search");

for (const m of methods) {
  const opt = document.createElement("option");
  opt.value = m;
  opt.textContent = m;
  methodEl.appendChild(opt);
}

document.getElementById("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  tab = btn.dataset.tab;
  for (const b of document.querySelectorAll(".tabs button")) {
    const active = b === btn;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  }
  renderPanel();
});

document.getElementById("save").addEventListener("click", () => {
  collect();
  vscode.postMessage({ type: "save", data: state });
});
document.getElementById("send").addEventListener("click", send);
protocolEl.addEventListener("change", () => {
  if (!state) return;
  collect();
  state.request.protocol = protocolEl.value;
  applyProtocolChrome();
  tab = defaultTab();
  renderPanel();
});
document.getElementById("ask").addEventListener("click", () => {
  vscode.postMessage({ type: "ask", intent: lastResult && !lastResult.passed ? "explain-failure" : "explain-response" });
});
document.getElementById("copyBody").addEventListener("click", () => {
  vscode.postMessage({ type: "copy", text: bodyEl.textContent || "" });
});
document.getElementById("copyCurl").addEventListener("click", () => vscode.postMessage({ type: "copyCurl" }));
document.getElementById("copyDebug").addEventListener("click", () => vscode.postMessage({ type: "copyDebug" }));
searchEl.addEventListener("input", () => renderResponse(lastResult));

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    send();
  }
});

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "load") {
    state = msg.data;
    state.request.protocol = state.request.protocol || "http";
    protocolEl.value = state.request.protocol;
    methodEl.value = state.request.method || "GET";
    urlEl.value = state.request.url || "";
    warnEl.textContent = msg.warning || "";
    applyProtocolChrome();
    if (!document.querySelector(`.tabs button[data-tab="${tab}"]`) || document.querySelector(`.tabs button[data-tab="${tab}"]`).hidden) {
      tab = defaultTab();
    }
    renderPanel();
  }
  if (msg.type === "running") {
    statusEl.textContent = "Sending\u2026";
    statusEl.className = "muted";
    bodyEl.textContent = "";
    timelineEl.textContent = "";
  }
  if (msg.type === "error") {
    statusEl.textContent = "Could not send";
    statusEl.className = "bad";
    bodyEl.textContent = msg.message;
  }
  if (msg.type === "result") {
    lastResult = msg.result;
    renderResponse(lastResult);
  }
  if (msg.type === "certPicked" && state) {
    state.request.tls = state.request.tls || {};
    state.request.tls.pfxFile = msg.path;
    renderPanel();
  }
  if (msg.type === "protoPicked" && state) {
    state.request.grpc = state.request.grpc || { service: "", method: "" };
    state.request.grpc.protoPath = msg.path;
    state.request.grpc.useReflection = false;
    renderPanel();
  }
  if (msg.type === "grpcCatalog") {
    const note = document.getElementById("grpcNote");
    if (msg.error) {
      if (note) note.textContent = msg.error;
      return;
    }
    grpcCatalog = msg.services || [];
    fillGrpcDropdowns();
    if (note) note.textContent = grpcCatalog.length ? `${grpcCatalog.length} service(s) loaded` : "No services found";
  }
});

function send() {
  collect();
  vscode.postMessage({ type: "run", data: state });
}

function collect() {
  if (!state) return;
  state.request.protocol = protocolEl.value || "http";
  state.request.method = methodEl.value;
  state.request.url = urlEl.value;
  if (state.request.protocol === "websocket") {
    const text = document.getElementById("wsMessages")?.value || "";
    state.request.websocket = {
      messages: text.split("\n").map((line) => line.trim()).filter(Boolean),
      waitMs: Number(document.getElementById("wsWait")?.value || state.request.websocket?.waitMs || 5000),
    };
  }
  if (state.request.protocol === "sse") {
    state.request.sse = {
      maxEvents: Number(document.getElementById("sseMax")?.value || 5),
      waitMs: Number(document.getElementById("sseWait")?.value || 8000),
    };
  }
  if (state.request.protocol === "grpc") {
    state.request.grpc = state.request.grpc || { service: "", method: "" };
    state.request.grpc.protoPath = document.getElementById("grpcProto")?.value || state.request.grpc.protoPath || "";
    state.request.grpc.useReflection = Boolean(document.getElementById("grpcReflect")?.checked);
    state.request.grpc.service = document.getElementById("grpcService")?.value || state.request.grpc.service || "";
    state.request.grpc.method = document.getElementById("grpcMethod")?.value || state.request.grpc.method || "";
    state.request.grpc.streaming = document.getElementById("grpcStream")?.value || state.request.grpc.streaming || "unary";
    state.request.grpc.message = document.getElementById("grpcMessage")?.value || state.request.grpc.message || "{}";
  }
}

function defaultTab() {
  const protocol = state?.request?.protocol || "http";
  if (protocol === "websocket") return "messages";
  if (protocol === "sse") return "stream";
  if (protocol === "grpc") return "call";
  return "params";
}

function applyProtocolChrome() {
  const protocol = protocolEl.value || "http";
  methodEl.hidden = protocol !== "http";
  const send = document.getElementById("send");
  send.textContent = protocol === "websocket" ? "Connect" : protocol === "sse" ? "Listen" : protocol === "grpc" ? "Call" : "Send";
  responseTitleEl.textContent = protocol === "websocket" ? "Message log" : protocol === "sse" ? "Event stream" : protocol === "grpc" ? "Call log" : "Response";
  const tabs = {
    params: protocol === "http",
    headers: true,
    body: protocol === "http",
    auth: protocol !== "grpc",
    scripts: true,
    tests: true,
    extract: true,
    messages: protocol === "websocket",
    stream: protocol === "sse",
    call: protocol === "grpc",
  };
  for (const button of document.querySelectorAll(".tabs button")) {
    const show = tabs[button.dataset.tab];
    button.hidden = show === false;
  }
}

function renderResponse(result) {
  if (!result) return;
  const ok = result.passed;
  statusEl.textContent = `${result.status ?? "No response"} \u00b7 ${result.timeMs} ms \u00b7 ${ok ? "Passed" : "Failed"}`;
  statusEl.className = ok ? "ok" : "bad";
  const pretty = result.response?.bodyJson
    ? JSON.stringify(result.response.bodyJson, null, 2)
    : result.response?.bodyText || result.error || "";
  const asserts = (result.assertions || [])
    .map((a) => `${a.passed ? "Passed" : "Failed"}: ${a.name}${a.error ? " \u2014 " + a.error : ""}`)
    .join("\n");
  const help = result.help
    ? `${result.help.message}\nCause: ${result.help.cause}\nFix: ${result.help.fix}\nDocs: ${result.help.docs}\n\n`
    : "";
  const text = `${help}${asserts ? asserts + "\n\n" : ""}${pretty}`;
  const query = (searchEl.value || "").toLowerCase();
  const protocol = state?.request?.protocol || "http";
  const logLines = protocolLog(protocol, result);
  for (const assertion of result.assertions || []) {
    logLines.unshift({
      dir: assertion.passed ? "Passed" : "Failed",
      text: `${assertion.name}${assertion.error ? " \u2014 " + assertion.error : ""}`,
    });
  }
  if (result.error) logLines.unshift({ dir: "Error", text: result.error });
  if (logLines.length) {
    logEl.hidden = false;
    bodyEl.hidden = true;
    logEl.innerHTML = logLines
      .filter((line) => !query || line.text.toLowerCase().includes(query) || line.dir.toLowerCase().includes(query))
      .map((line) => `<li><span class="dir">${escapeHtml(line.dir)}</span>${escapeHtml(line.text)}</li>`)
      .join("");
  } else {
    logEl.hidden = true;
    bodyEl.hidden = false;
    bodyEl.textContent = query ? text.split("\n").filter((line) => line.toLowerCase().includes(query)).join("\n") : text;
  }
  const timeline = result.timeline;
  timelineEl.textContent = timeline
    ? [
        `URL: ${timeline.resolvedUrl}`,
        `Retries: ${timeline.retries}`,
        `Timings: ${JSON.stringify(timeline.timings)}`,
        `TLS: ${timeline.tls ? JSON.stringify(timeline.tls) : "not used"}`,
        `Redirects: ${(timeline.redirects || []).map((hop) => hop.status + " " + hop.url).join(" \u2192 ") || "none"}`,
        `Variables: ${(timeline.variables || []).map((item) => item.name + " from " + item.scope).join(", ") || "none"}`,
        "Headers:",
        JSON.stringify(timeline.requestHeaders || {}, null, 2),
      ].join("\n")
    : "";
}

function protocolLog(protocol, result) {
  const body = result.response?.bodyJson;
  if (protocol === "websocket") {
    const sent = (state.request.websocket?.messages || []).map((text) => ({ dir: "Sent", text }));
    const received = (body?.messages || []).map((text) => ({ dir: "Received", text: String(text) }));
    return [...sent, ...received];
  }
  if (protocol === "sse") {
    return (body?.events || []).map((event) => ({
      dir: event.event || "message",
      text: event.data || "",
    }));
  }
  if (protocol === "grpc") {
    const sent = [{ dir: "Sent", text: state.request.grpc?.message || "{}" }];
    const received = body?.messages
      ? body.messages.map((item) => ({ dir: "Received", text: JSON.stringify(item) }))
      : [{ dir: "Received", text: JSON.stringify(body ?? {}, null, 2) }];
    return [...sent, ...received];
  }
  return [];
}

function renderPanel() {
  if (!state) return;
  const req = state.request;
  if (tab === "messages") {
    panelEl.innerHTML = `<div class="field"><label for="wsWait">Wait (ms)</label><input id="wsWait" type="number" value="${escapeAttr(String(req.websocket?.waitMs || 5000))}" /></div>
      <div class="field"><label for="wsMessages">Messages to send</label></div>
      <textarea id="wsMessages" aria-label="WebSocket messages, one per line">${escapeHtml((req.websocket?.messages || []).join("\n"))}</textarea>
      <p class="muted">One message per line. Connect sends them and records the replies in the message log.</p>`;
  } else if (tab === "stream") {
    panelEl.innerHTML = `<div class="field"><label for="sseMax">Max events</label><input id="sseMax" type="number" value="${escapeAttr(String(req.sse?.maxEvents || 5))}" /></div>
      <div class="field"><label for="sseWait">Wait (ms)</label><input id="sseWait" type="number" value="${escapeAttr(String(req.sse?.waitMs || 8000))}" /></div>
      <p class="muted">Listen opens the event stream and shows each event below.</p>`;
  } else if (tab === "call") {
    const grpc = req.grpc || { service: "", method: "", message: "{\n}\n", streaming: "unary" };
    panelEl.innerHTML = `<div class="row">
        <label for="grpcReflect"><input id="grpcReflect" type="checkbox" ${grpc.useReflection ? "checked" : ""} /> Use server reflection</label>
      </div>
      <div class="row">
        <label class="sr" for="grpcProto">Proto file</label>
        <input id="grpcProto" placeholder="service.proto" value="${escapeAttr(grpc.protoPath || "")}" ${grpc.useReflection ? "disabled" : ""} />
        <button id="browseProto" type="button">Browse</button>
        <button id="loadGrpc" type="button">Load</button>
      </div>
      <div class="field"><label for="grpcService">Service</label><select id="grpcService"><option value="${escapeAttr(grpc.service || "")}">${escapeHtml(grpc.service || "Load a proto or reflection")}</option></select></div>
      <div class="field"><label for="grpcMethod">Method</label><select id="grpcMethod"><option value="${escapeAttr(grpc.method || "")}">${escapeHtml(grpc.method || "Select a method")}</option></select></div>
      <div class="field"><label for="grpcStream">Call type</label>
        <select id="grpcStream">${["unary", "server", "client", "bidi"].map((item) => `<option value="${item}" ${grpc.streaming === item ? "selected" : ""}>${item}</option>`).join("")}</select>
      </div>
      <div class="field"><label for="grpcMessage">Message JSON</label></div>
      <textarea id="grpcMessage" aria-label="gRPC message JSON">${escapeHtml(grpc.message || "{\n}\n")}</textarea>
      <p id="grpcNote" class="muted" role="status">Load a proto file or reflection to fill the service and method lists. Choosing a method inserts a JSON template.</p>`;
    document.getElementById("browseProto")?.addEventListener("click", () => vscode.postMessage({ type: "pickProto" }));
    document.getElementById("loadGrpc")?.addEventListener("click", () => {
      collect();
      vscode.postMessage({
        type: "inspectGrpc",
        protoPath: state.request.grpc?.protoPath,
        target: state.request.url,
        useReflection: state.request.grpc?.useReflection,
      });
    });
    document.getElementById("grpcReflect")?.addEventListener("change", () => {
      collect();
      renderPanel();
    });
    document.getElementById("grpcService")?.addEventListener("change", () => fillGrpcDropdowns());
    document.getElementById("grpcMethod")?.addEventListener("change", () => applyGrpcMethod());
  } else if (tab === "params") panelEl.innerHTML = kvTable("params", req.params || []);
  else if (tab === "headers") panelEl.innerHTML = kvTable("headers", req.headers || []);
  else if (tab === "auth") panelEl.innerHTML = authForm(req.auth || { type: "none" });
  else if (tab === "body") panelEl.innerHTML = bodyForm(req.body || { type: "none" });
  else if (tab === "scripts") {
    panelEl.innerHTML = `<div class="field"><label for="pre">Before send</label></div>
      <textarea id="pre" aria-label="Script to run before send">${escapeHtml(state.scripts?.pre || "")}</textarea>
      <div class="field"><label for="post">After response</label></div>
      <textarea id="post" aria-label="Script to run after the response">${escapeHtml(state.scripts?.post || "")}</textarea>`;
  } else if (tab === "tests") {
    const tests = state.tests || [];
    panelEl.innerHTML = tests.map((t, i) =>
      `<div class="field"><label>Test ${i + 1}</label><input data-test-name="${i}" value="${escapeAttr(t.name || "")}" /></div>
       <textarea data-test-expr="${i}" aria-label="Test expression">${escapeHtml(t.expression || t.script || "")}</textarea>`).join("")
      + `<button id="addTest">Add test</button>`;
    document.getElementById("addTest")?.addEventListener("click", () => {
      state.tests = state.tests || [];
      state.tests.push({ name: "Status is 200", expression: "res.status === 200" });
      renderPanel();
    });
  } else if (tab === "extract") {
    const rules = state.extract || [];
    panelEl.innerHTML = rules.map((r, i) =>
      `<div class="field"><label>Variable</label><input data-ex-name="${i}" value="${escapeAttr(r.name || "")}" /></div>
       <div class="field"><label>JSON path</label><input data-ex-path="${i}" value="${escapeAttr(r.path || "")}" /></div>`).join("")
      + `<button id="addExtract">Add extract</button>`;
    document.getElementById("addExtract")?.addEventListener("click", () => {
      state.extract = state.extract || [];
      state.extract.push({ name: "id", from: "body", path: "$.id" });
      renderPanel();
    });
  }
  bindEditors();
}

function kvTable(kind, rows) {
  const body = (rows.length ? rows : [{ name: "", value: "" }]).map((r, i) =>
    `<tr><td><input aria-label="${kind} name" data-kv="${kind}" data-i="${i}" data-f="name" value="${escapeAttr(r.name || "")}" /></td>
     <td><input aria-label="${kind} value" data-kv="${kind}" data-i="${i}" data-f="value" value="${escapeAttr(r.value || "")}" /></td></tr>`).join("");
  return `<table class="kv"><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody>${body}</tbody></table>
    <button data-add="${kind}">Add row</button>`;
}

function authForm(auth) {
  return `<div class="field"><label for="authType">Type</label>
    <select id="authType">${["none", "inherit", "bearer", "basic", "digest", "apikey", "oauth1", "oauth2", "aws", "azure", "azure-storage", "google", "hawk", "edgegrid", "ntlm", "negotiate", "jwt", "asap", "cookie", "custom"].map((t) => `<option ${auth.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <p class="muted">Secret values should use {{variables}}. The runner resolves them from the environment, .env, or the editor secret store.</p>
    <details>
      <summary>Credentials</summary>
      <div class="field"><label for="authToken">Token or key</label><input id="authToken" value="${escapeAttr(auth.token || auth.value || "")}" /></div>
      <div class="field"><label for="authUser">Username or client id</label><input id="authUser" value="${escapeAttr(auth.username || auth.oauth2?.clientId || "")}" /></div>
      <div class="field"><label for="authPass">Password or secret</label><input id="authPass" type="password" value="${escapeAttr(auth.password || auth.oauth2?.clientSecret || "")}" /></div>
      <div class="field"><label for="authKey">API key name</label><input id="authKey" value="${escapeAttr(auth.key || "")}" /></div>
      <div class="field"><label for="authUrl">Token URL</label><input id="authUrl" value="${escapeAttr(auth.oauth2?.accessTokenUrl || "")}" /></div>
    </details>
    <div class="field"><label for="certPath">Client certificate</label><input id="certPath" readonly value="${escapeAttr(state.request.tls?.pfxFile || "")}" placeholder="No PFX or P12 selected" /></div>
    <button id="pickCert">Choose PFX or P12</button>
    <p class="muted">The passphrase stays in the editor secret prompt or X360_CLIENT_CERT_PASSPHRASE. It is not saved in YAML.</p>`;
}

function bodyForm(body) {
  return `<div class="field"><label for="bodyType">Body type</label>
    <select id="bodyType">${["none", "json", "form", "multipart", "raw", "graphql"].map((t) => `<option ${body.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <textarea id="bodyText" aria-label="Request body">${escapeHtml(body.json || body.raw || body.graphql?.query || "")}</textarea>
    <details>
      <summary>GraphQL variables</summary>
      <textarea id="gqlVars" aria-label="GraphQL variables">${escapeHtml(body.graphql?.variables || "")}</textarea>
    </details>`;
}

function bindEditors() {
  panelEl.querySelectorAll("input[data-kv]").forEach((input) => {
    input.addEventListener("change", () => {
      const kind = input.dataset.kv;
      const i = Number(input.dataset.i);
      const field = input.dataset.f;
      state.request[kind] = state.request[kind] || [];
      while (state.request[kind].length <= i) state.request[kind].push({ name: "", value: "", enabled: true });
      state.request[kind][i][field] = input.value;
    });
  });
  panelEl.querySelector("[data-add]")?.addEventListener("click", (e) => {
    const kind = e.target.dataset.add;
    state.request[kind] = state.request[kind] || [];
    state.request[kind].push({ name: "", value: "", enabled: true });
    renderPanel();
  });
  document.getElementById("authType")?.addEventListener("change", (e) => {
    state.request.auth = state.request.auth || {};
    state.request.auth.type = e.target.value;
  });
  document.getElementById("pickCert")?.addEventListener("click", () => {
    vscode.postMessage({ type: "pickCert" });
  });
  const bind = (id, fn) => document.getElementById(id)?.addEventListener("change", fn);
  bind("authToken", (e) => {
    state.request.auth = state.request.auth || { type: "bearer" };
    if (state.request.auth.type === "apikey") state.request.auth.value = e.target.value;
    else state.request.auth.token = e.target.value;
  });
  bind("authUser", (e) => {
    state.request.auth = state.request.auth || { type: "basic" };
    if (state.request.auth.type === "oauth2") {
      state.request.auth.oauth2 = state.request.auth.oauth2 || { accessTokenUrl: "", clientId: "", clientSecret: "" };
      state.request.auth.oauth2.clientId = e.target.value;
    } else state.request.auth.username = e.target.value;
  });
  bind("authPass", (e) => {
    state.request.auth = state.request.auth || { type: "basic" };
    if (state.request.auth.type === "oauth2") {
      state.request.auth.oauth2 = state.request.auth.oauth2 || { accessTokenUrl: "", clientId: "", clientSecret: "" };
      state.request.auth.oauth2.clientSecret = e.target.value;
    } else state.request.auth.password = e.target.value;
  });
  bind("authKey", (e) => {
    state.request.auth = state.request.auth || { type: "apikey" };
    state.request.auth.key = e.target.value;
  });
  bind("authUrl", (e) => {
    state.request.auth = { type: "oauth2", oauth2: { ...(state.request.auth?.oauth2 || {}), accessTokenUrl: e.target.value, clientId: state.request.auth?.oauth2?.clientId || "", clientSecret: state.request.auth?.oauth2?.clientSecret || "", grantType: "client_credentials" } };
  });
  bind("bodyType", (e) => {
    state.request.body = state.request.body || {};
    state.request.body.type = e.target.value;
  });
  bind("bodyText", (e) => {
    state.request.body = state.request.body || { type: "json" };
    if (state.request.body.type === "graphql") {
      state.request.body.graphql = state.request.body.graphql || { query: "" };
      state.request.body.graphql.query = e.target.value;
    } else if (state.request.body.type === "raw") state.request.body.raw = e.target.value;
    else state.request.body.json = e.target.value;
  });
  bind("gqlVars", (e) => {
    state.request.body = state.request.body || { type: "graphql", graphql: { query: "" } };
    state.request.body.graphql = state.request.body.graphql || { query: "" };
    state.request.body.graphql.variables = e.target.value;
  });
  bind("pre", (e) => { state.scripts = state.scripts || {}; state.scripts.pre = e.target.value; });
  bind("post", (e) => { state.scripts = state.scripts || {}; state.scripts.post = e.target.value; });
  panelEl.querySelectorAll("[data-test-name]").forEach((input) => {
    input.addEventListener("change", () => { state.tests[Number(input.dataset.testName)].name = input.value; });
  });
  panelEl.querySelectorAll("[data-test-expr]").forEach((input) => {
    input.addEventListener("change", () => { state.tests[Number(input.dataset.testExpr)].expression = input.value; });
  });
  panelEl.querySelectorAll("[data-ex-name]").forEach((input) => {
    input.addEventListener("change", () => { state.extract[Number(input.dataset.exName)].name = input.value; });
  });
  panelEl.querySelectorAll("[data-ex-path]").forEach((input) => {
    input.addEventListener("change", () => {
      state.extract[Number(input.dataset.exPath)].from = "body";
      state.extract[Number(input.dataset.exPath)].path = input.value;
    });
  });
}

function fillGrpcDropdowns() {
  const serviceEl = document.getElementById("grpcService");
  const methodElGrpc = document.getElementById("grpcMethod");
  if (!serviceEl || !methodElGrpc || !grpcCatalog.length) return;
  const currentService = state.request.grpc?.service || grpcCatalog[0].name;
  serviceEl.innerHTML = grpcCatalog.map((service) => `<option value="${escapeAttr(service.name)}" ${service.name === currentService ? "selected" : ""}>${escapeHtml(service.name)}</option>`).join("");
  const service = grpcCatalog.find((item) => item.name === serviceEl.value) || grpcCatalog[0];
  const currentMethod = state.request.grpc?.method || service.methods[0]?.name || "";
  methodElGrpc.innerHTML = service.methods.map((method) => `<option value="${escapeAttr(method.name)}" ${method.name === currentMethod ? "selected" : ""}>${escapeHtml(method.name)} \u00b7 ${escapeHtml(method.streaming)}</option>`).join("");
  applyGrpcMethod();
}

function applyGrpcMethod() {
  const service = grpcCatalog.find((item) => item.name === document.getElementById("grpcService")?.value);
  const method = service?.methods.find((item) => item.name === document.getElementById("grpcMethod")?.value);
  if (!method || !state) return;
  state.request.grpc = state.request.grpc || { service: "", method: "" };
  state.request.grpc.service = service.name;
  state.request.grpc.method = method.name;
  state.request.grpc.streaming = method.streaming;
  const streamEl = document.getElementById("grpcStream");
  if (streamEl) streamEl.value = method.streaming;
  const messageEl = document.getElementById("grpcMessage");
  if (messageEl && (!messageEl.value.trim() || messageEl.value.trim() === "{}")) {
    messageEl.value = method.streaming === "client" || method.streaming === "bidi" ? `[\n${method.template}\n]` : method.template;
  }
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

vscode.postMessage({ type: "ready" });

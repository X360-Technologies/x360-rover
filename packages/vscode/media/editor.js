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
for (const button of document.querySelectorAll(".tabs button")) {
  button.tabIndex = button.classList.contains("active") ? 0 : -1;
}

document.getElementById("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  selectTab(btn.dataset.tab);
});
document.getElementById("tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
  const buttons = [...document.querySelectorAll(".tabs button")].filter((button) => !button.hidden);
  const index = buttons.indexOf(document.activeElement);
  if (index < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus();
  selectTab(buttons[next].dataset.tab);
});

function selectTab(next) {
  tab = next;
  for (const b of document.querySelectorAll(".tabs button")) {
    const active = b.dataset.tab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
    b.tabIndex = active ? 0 : -1;
  }
  renderPanel();
}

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
  if ((msg.type === "tlsPicked" || msg.type === "certPicked") && state) {
    state.request.tls = state.request.tls || {};
    if (!msg.kind || msg.kind === "pfx") state.request.tls.pfxFile = msg.path;
    if (msg.kind === "cert") state.request.tls.certFile = msg.path;
    if (msg.kind === "key") state.request.tls.keyFile = msg.path;
    if (msg.kind === "ca") state.request.tls.caFile = msg.path;
    delete state.request.tls.passphrase;
    renderPanel();
  }
  if (msg.type === "tokenStatus") {
    const status = document.getElementById("tokenStatus");
    if (status) {
      status.textContent = msg.message || "";
      status.className = msg.ok ? "ok" : "bad";
    }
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
  collectAuth();
  collectBody();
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
    auth: true,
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
  const grpc = result.response?.grpc;
  const grpcLabel = grpc ? ` \u00b7 gRPC ${grpc.status} (${grpc.code})` : "";
  statusEl.textContent = `${result.status ?? "No response"}${grpcLabel} \u00b7 ${result.timeMs} ms \u00b7 ${ok ? "Passed" : "Failed"}`;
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
  const grpcText = grpc
    ? `gRPC ${grpc.status} (${grpc.code})\n${grpc.message || ""}\nTrailers: ${JSON.stringify(grpc.trailers || {}, null, 2)}\n\n`
    : "";
  const text = `${help}${grpcText}${asserts ? asserts + "\n\n" : ""}${pretty}`;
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
        <select id="grpcStream">${[["unary", "Unary"], ["server", "Server streaming"], ["client", "Client streaming"], ["bidi", "Bidirectional"]].map(([value, label]) => `<option value="${value}" ${grpc.streaming === value ? "selected" : ""}>${label}</option>`).join("")}</select>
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
      `<div class="field"><label for="testName${i}">Test ${i + 1}</label><input id="testName${i}" data-test-name="${i}" value="${escapeAttr(t.name || "")}" /></div>
       <label class="sr" for="testExpr${i}">Test ${i + 1} expression</label>
       <textarea id="testExpr${i}" data-test-expr="${i}">${escapeHtml(t.expression || t.script || "")}</textarea>`).join("")
      + `<button id="addTest">Add test</button>`;
    document.getElementById("addTest")?.addEventListener("click", () => {
      state.tests = state.tests || [];
      state.tests.push({ name: "Status is 200", expression: "res.status === 200" });
      renderPanel();
    });
  } else if (tab === "extract") {
    const rules = state.extract || [];
    panelEl.innerHTML = rules.map((r, i) =>
      `<div class="field"><label for="exName${i}">Variable</label><input id="exName${i}" data-ex-name="${i}" value="${escapeAttr(r.name || "")}" /></div>
       <div class="field"><label for="exPath${i}">JSON path</label><input id="exPath${i}" data-ex-path="${i}" value="${escapeAttr(r.path || "")}" /></div>`).join("")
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
    `<tr><td><label class="sr" for="${kind}Name${i}">${kind} name ${i + 1}</label><input id="${kind}Name${i}" data-kv="${kind}" data-i="${i}" data-f="name" value="${escapeAttr(r.name || "")}" /></td>
     <td><label class="sr" for="${kind}Value${i}">${kind} value ${i + 1}</label><input id="${kind}Value${i}" data-kv="${kind}" data-i="${i}" data-f="value" value="${escapeAttr(r.value || "")}" /></td></tr>`).join("");
  return `<table class="kv"><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody>${body}</tbody></table>
    <button data-add="${kind}">Add row</button>`;
}

const AUTH_GROUPS = [
  ["Common", [["none", "No auth"], ["inherit", "Inherit from parent"], ["bearer", "Bearer token"], ["basic", "Basic"], ["apikey", "API key"]]],
  ["OAuth", [["oauth2", "OAuth 2.0"], ["oauth1", "OAuth 1.0a"]]],
  ["Cloud", [["aws", "AWS Signature v4"], ["azure", "Microsoft Entra ID / Azure"], ["azure-storage", "Azure Storage (SharedKey/SAS)"], ["google", "Google Cloud"]]],
  ["Enterprise", [["ntlm", "NTLM"], ["negotiate", "Kerberos / Negotiate"], ["digest", "Digest"]]],
  ["Other", [["jwt", "JWT"], ["hawk", "Hawk"], ["edgegrid", "Akamai EdgeGrid"], ["asap", "Atlassian ASAP"], ["cookie", "Cookie session"], ["custom", "Custom script"]]],
];

const AUTH_HELP = {
  none: ["This request sends no authentication.", "none"],
  inherit: ["Uses the auth set on the folder or collection.", "inherit"],
  bearer: ["Sends the token as Authorization: Bearer.", "bearer-token"],
  basic: ["Sends the username and password with the request.", "basic"],
  apikey: ["Sends the key in a header, the query string, or a cookie.", "api-key"],
  oauth2: ["Choose a grant, fill in the client, then Get token to check it.", "oauth-20"],
  oauth1: ["Signs the request with the consumer key and secret.", "oauth-10a"],
  aws: ["Signs the request with AWS Signature Version 4.", "aws-signature-v4"],
  azure: ["Gets a Microsoft Entra ID token for this request.", "microsoft-entra-id"],
  "azure-storage": ["Signs with a storage account key or a SAS token.", "azure-storage"],
  google: ["Uses a service account, an access token, or gcloud.", "google-cloud"],
  ntlm: ["Answers the server NTLM challenge.", "ntlm"],
  negotiate: ["Uses a Kerberos ticket, or the token you supply.", "kerberos-negotiate"],
  digest: ["Answers the server Digest challenge.", "digest"],
  jwt: ["Signs a JWT and sends it with the request.", "jwt"],
  hawk: ["Signs the request with the Hawk id and key.", "hawk"],
  edgegrid: ["Signs the request with Akamai EdgeGrid credentials.", "akamai-edgegrid"],
  asap: ["Signs an Atlassian ASAP token.", "atlassian-asap"],
  cookie: ["Sends the cookie string with the request.", "cookie-session"],
  custom: ["Adds the headers and query values below.", "custom-script"],
};

function field(id, label, value, placeholder, type) {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type || "text"}" placeholder="${escapeAttr(placeholder || "")}" value="${escapeAttr(value || "")}" /></div>`;
}

function authForm(auth) {
  const type = auth.type || "none";
  const options = AUTH_GROUPS.map(([group, items]) =>
    `<optgroup label="${group}">${items.map(([value, label]) => `<option value="${value}" ${type === value ? "selected" : ""}>${label}</option>`).join("")}</optgroup>`,
  ).join("");
  const help = AUTH_HELP[type] || AUTH_HELP.none;
  return `<div class="field"><label for="authType">Type</label><select id="authType">${options}</select></div>
    <p class="help">${help[0]} <button type="button" class="link" id="authDocs" data-section="${help[1]}">Learn more</button></p>
    ${authFields(auth)}
    <p class="muted">Secret values should use {{variables}}. The runner resolves them from the environment, .env, or the editor secret store.</p>
    <div class="field"><label for="certPath">Client certificate</label><input id="certPath" readonly value="${escapeAttr(state.request.tls?.certFile || "")}" placeholder="No PEM certificate selected" /></div>
    <button id="pickClientCert" type="button">Choose certificate</button>
    <div class="field"><label for="keyPath">Client key</label><input id="keyPath" readonly value="${escapeAttr(state.request.tls?.keyFile || "")}" placeholder="No private key selected" /></div>
    <button id="pickClientKey" type="button">Choose key</button>
    <div class="field"><label for="caPath">Custom CA</label><input id="caPath" readonly value="${escapeAttr(state.request.tls?.caFile || "")}" placeholder="No CA selected" /></div>
    <button id="pickCa" type="button">Choose CA</button>
    <div class="field"><label for="pfxPath">PFX or P12</label><input id="pfxPath" readonly value="${escapeAttr(state.request.tls?.pfxFile || "")}" placeholder="No PFX or P12 selected" /></div>
    <button id="pickCert" type="button">Choose PFX or P12</button>
    <button id="storePassphrase" type="button">Store passphrase</button>
    <p class="help">The certificate is sent on the TLS connection for HTTP and gRPC. <button type="button" class="link" id="certDocs" data-section="client-certificate">Learn more</button></p>
    <p class="muted">The passphrase is stored as a secret. It is not saved in YAML, and AI tools see the secret name only.</p>`;
}

function authFields(auth) {
  const type = auth.type || "none";
  if (type === "none" || type === "inherit") return "";
  if (type === "bearer") return field("authToken", "Token", auth.token, "{{token}}", "password");
  if (type === "basic" || type === "digest") {
    return field("authUser", "Username", auth.username, "{{username}}") + field("authPass", "Password", auth.password, "{{password}}", "password");
  }
  if (type === "apikey") {
    const where = auth.in || "header";
    return field("authKey", "Key name", auth.key, "X-API-Key")
      + field("authToken", "Key value", auth.value, "{{apiKey}}", "password")
      + `<div class="field"><label for="authIn">Add to</label><select id="authIn">${[["header", "Header"], ["query", "Query"], ["cookie", "Cookie"]].map(([value, label]) => `<option value="${value}" ${where === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>`;
  }
  if (type === "oauth2") {
    const oauth = auth.oauth2 || {};
    const grant = oauth.grantType || "client_credentials";
    const grants = [["client_credentials", "Client credentials"], ["password", "Password"], ["authorization_code", "Authorization code"], ["refresh_token", "Refresh token"], ["device_code", "Device code"], ["jwt_bearer", "JWT bearer"], ["token_exchange", "Token exchange"], ["implicit", "Implicit"]];
    let html = `<div class="field"><label for="grantType">Grant type</label><select id="grantType">${grants.map(([value, label]) => `<option value="${value}" ${grant === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>`;
    html += field("authUrl", "Token URL", oauth.accessTokenUrl, "https://login.example/oauth/token");
    html += field("authUser", "Client id", oauth.clientId, "{{clientId}}");
    html += field("authPass", "Client secret", oauth.clientSecret, "{{clientSecret}}", "password");
    html += field("authScope", "Scope", oauth.scope, "openid profile");
    if (grant === "password") html += field("oauthUser", "Username", oauth.username, "{{username}}") + field("oauthPass", "Password", oauth.password, "{{password}}", "password");
    if (grant === "authorization_code") html += field("authzUrl", "Authorization URL", oauth.authorizationUrl, "https://login.example/authorize") + field("redirectUri", "Redirect URI", oauth.redirectUri, "http://127.0.0.1/callback");
    if (grant === "refresh_token") html += field("refreshToken", "Refresh token", oauth.refreshToken, "{{refreshToken}}", "password");
    if (grant === "device_code") html += field("deviceUrl", "Device authorization URL", oauth.deviceAuthorizationUrl, "https://login.example/devicecode");
    html += `<div class="row"><button id="getToken" type="button" class="primary">Get token</button><span id="tokenStatus" class="muted" role="status">No token requested yet.</span></div>`;
    return html;
  }
  if (type === "oauth1") {
    const oauth = auth.oauth1 || {};
    return field("oauth1Key", "Consumer key", oauth.consumerKey, "{{consumerKey}}")
      + field("oauth1Secret", "Consumer secret", oauth.consumerSecret, "{{consumerSecret}}", "password")
      + field("oauth1Token", "Token", oauth.token, "Optional")
      + field("oauth1TokenSecret", "Token secret", oauth.tokenSecret, "Optional", "password");
  }
  if (type === "aws") {
    const aws = auth.aws || {};
    return field("awsKey", "Access key id", aws.accessKeyId, "{{awsKey}}")
      + field("awsSecret", "Secret access key", aws.secretAccessKey, "{{awsSecret}}", "password")
      + field("awsRegion", "Region", aws.region, "us-east-1")
      + field("awsService", "Service", aws.service, "execute-api")
      + field("awsSession", "Session token", aws.sessionToken, "Optional", "password");
  }
  if (type === "azure") {
    const azure = auth.azure || {};
    const mode = azure.mode || "client_credentials";
    return `<div class="field"><label for="azureMode">Mode</label><select id="azureMode">${[["client_credentials", "Client credentials"], ["authorization_code", "Authorization code"], ["device_code", "Device code"], ["managed_identity", "Managed identity"], ["azure_cli", "Azure CLI"]].map(([value, label]) => `<option value="${value}" ${mode === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>`
      + field("azureTenant", "Tenant id", azure.tenantId, "{{tenantId}}")
      + field("azureClient", "Client id", azure.clientId, "{{clientId}}")
      + field("azureSecret", "Client secret", azure.clientSecret, "{{clientSecret}}", "password")
      + field("azureScope", "Scope", azure.scope, "https://management.azure.com/.default");
  }
  if (type === "azure-storage") {
    const storage = auth.azureStorage || {};
    return field("storageAccount", "Account", storage.account, "mystorage")
      + field("storageKey", "Account key", storage.accountKey, "{{accountKey}}", "password")
      + field("storageSas", "SAS token", storage.sas, "Optional", "password");
  }
  if (type === "google") {
    const google = auth.google || {};
    const mode = google.mode || "service_account";
    return `<div class="field"><label for="googleMode">Mode</label><select id="googleMode">${[["service_account", "Service account"], ["access_token", "Access token"], ["gcloud", "gcloud"]].map(([value, label]) => `<option value="${value}" ${mode === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>`
      + field("googleEmail", "Client email", google.clientEmail, "svc@project.iam.gserviceaccount.com")
      + field("googleKey", "Private key", google.privateKey, "{{privateKey}}", "password")
      + field("googleToken", "Access token", google.accessToken, "{{googleToken}}", "password");
  }
  if (type === "ntlm") {
    const ntlm = auth.ntlm || {};
    return field("authUser", "Username", ntlm.username || auth.username, "{{username}}")
      + field("authPass", "Password", ntlm.password || auth.password, "{{password}}", "password")
      + field("ntlmDomain", "Domain", ntlm.domain, "Optional");
  }
  if (type === "negotiate") {
    const negotiate = auth.negotiate || {};
    return field("negotiateService", "Service", negotiate.service, "HTTP@api.example")
      + field("authToken", "Token", negotiate.token || auth.token, "Optional. Leave blank to use Kerberos.", "password");
  }
  if (type === "jwt") {
    const jwt = auth.jwt || {};
    return field("jwtAlg", "Algorithm", jwt.algorithm || "HS256", "HS256")
      + field("jwtSecret", "Secret or private key", jwt.secret || jwt.privateKey, "{{jwtSecret}}", "password");
  }
  if (type === "hawk") {
    const hawk = auth.hawk || {};
    return field("hawkId", "Hawk id", hawk.id, "{{hawkId}}") + field("hawkKey", "Hawk key", hawk.key, "{{hawkKey}}", "password");
  }
  if (type === "edgegrid") {
    const edge = auth.edgegrid || {};
    return field("edgeClient", "Client token", edge.clientToken, "{{clientToken}}")
      + field("edgeSecret", "Client secret", edge.clientSecret, "{{clientSecret}}", "password")
      + field("edgeAccess", "Access token", edge.accessToken, "{{accessToken}}", "password");
  }
  if (type === "asap") {
    const asap = auth.asap || {};
    return field("asapIssuer", "Issuer", asap.issuer, "issuer")
      + field("asapAudience", "Audience", asap.audience, "audience")
      + field("asapKid", "Key id", asap.keyId, "key-1")
      + field("asapKey", "Private key", asap.privateKey, "{{privateKey}}", "password");
  }
  if (type === "cookie") return field("authToken", "Cookie", auth.cookie?.cookie || auth.value, "session={{session}}");
  if (type === "custom") {
    const headers = Object.entries(auth.custom?.headers || {}).map(([name, value]) => `${name}: ${value}`).join("\n");
    return `<div class="field"><label for="customHeaders">Headers</label></div><textarea id="customHeaders" placeholder="X-Custom: {{value}}">${escapeHtml(headers)}</textarea>`;
  }
  return "";
}

function bodyForm(body) {
  const labels = [["none", "None"], ["json", "JSON"], ["form", "Form URL-encoded"], ["multipart", "Multipart form"], ["raw", "Raw text"], ["graphql", "GraphQL"]];
  const type = body.type || "none";
  const text = type === "graphql" ? body.graphql?.query || "" : type === "raw" ? body.raw || "" : type === "form" ? formText(body.form) : type === "multipart" ? formText(body.multipart) : body.json || "";
  const editor = type === "none" ? `<p class="muted">This request sends no body.</p>` : `<label class="sr" for="bodyText">Request body</label><textarea id="bodyText" placeholder="${type === "json" ? "{ }" : type === "graphql" ? "query { }" : "Request body"}">${escapeHtml(text)}</textarea>`;
  const vars = type === "graphql" ? `<div class="field"><label for="gqlVars">GraphQL variables</label></div><textarea id="gqlVars" placeholder="{ }">${escapeHtml(body.graphql?.variables || "")}</textarea>` : "";
  return `<div class="field"><label for="bodyType">Body type</label>
    <select id="bodyType">${labels.map(([value, label]) => `<option value="${value}" ${type === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>
    ${editor}${vars}`;
}

function formText(rows) {
  return (rows || []).map((row) => `${row.name || ""}=${row.value || row.src || ""}`).join("\n");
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
    collectAuth();
    state.request.auth = state.request.auth || {};
    state.request.auth.type = e.target.value;
    renderPanel();
    document.getElementById("authType")?.focus();
  });
  document.getElementById("authDocs")?.addEventListener("click", (e) => {
    vscode.postMessage({ type: "openAuthDocs", section: e.target.dataset.section });
  });
  document.getElementById("certDocs")?.addEventListener("click", (e) => {
    vscode.postMessage({ type: "openAuthDocs", section: e.target.dataset.section });
  });
  document.getElementById("grantType")?.addEventListener("change", () => {
    collectAuth();
    renderPanel();
    document.getElementById("grantType")?.focus();
  });
  document.getElementById("getToken")?.addEventListener("click", () => {
    collect();
    const status = document.getElementById("tokenStatus");
    if (status) {
      status.textContent = "Getting token…";
      status.className = "muted";
    }
    vscode.postMessage({ type: "getToken", data: state });
  });
  document.getElementById("pickCert")?.addEventListener("click", () => {
    vscode.postMessage({ type: "pickTls", kind: "pfx" });
  });
  document.getElementById("pickClientCert")?.addEventListener("click", () => {
    vscode.postMessage({ type: "pickTls", kind: "cert" });
  });
  document.getElementById("pickClientKey")?.addEventListener("click", () => {
    vscode.postMessage({ type: "pickTls", kind: "key" });
  });
  document.getElementById("pickCa")?.addEventListener("click", () => {
    vscode.postMessage({ type: "pickTls", kind: "ca" });
  });
  document.getElementById("storePassphrase")?.addEventListener("click", () => {
    vscode.postMessage({ type: "storePassphrase" });
  });
  const bind = (id, fn) => document.getElementById(id)?.addEventListener("change", fn);
  bind("bodyType", (e) => {
    state.request.body = state.request.body || {};
    state.request.body.type = e.target.value;
    renderPanel();
    document.getElementById("bodyType")?.focus();
  });
  bind("bodyText", (e) => {
    state.request.body = state.request.body || { type: "json" };
    if (state.request.body.type === "graphql") {
      state.request.body.graphql = state.request.body.graphql || { query: "" };
      state.request.body.graphql.query = e.target.value;
    } else if (state.request.body.type === "raw") state.request.body.raw = e.target.value;
    else if (state.request.body.type === "form") state.request.body.form = parseForm(e.target.value);
    else if (state.request.body.type === "multipart") state.request.body.multipart = parseForm(e.target.value).map((row) => ({ name: row.name, value: row.value, type: "text" }));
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

function collectBody() {
  const typeEl = document.getElementById("bodyType");
  const textEl = document.getElementById("bodyText");
  if (!state || !typeEl) return;
  state.request.body = state.request.body || { type: "none" };
  state.request.body.type = typeEl.value;
  if (!textEl) return;
  if (typeEl.value === "graphql") {
    state.request.body.graphql = state.request.body.graphql || { query: "" };
    state.request.body.graphql.query = textEl.value;
    const vars = document.getElementById("gqlVars");
    if (vars) state.request.body.graphql.variables = vars.value;
  } else if (typeEl.value === "raw") state.request.body.raw = textEl.value;
  else if (typeEl.value === "form") state.request.body.form = parseForm(textEl.value);
  else if (typeEl.value === "multipart") state.request.body.multipart = parseForm(textEl.value).map((row) => ({ name: row.name, value: row.value, type: "text" }));
  else if (typeEl.value === "json") state.request.body.json = textEl.value;
}

function parseForm(text) {
  return String(text || "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const split = line.indexOf("=");
    return split < 0 ? { name: line, value: "", enabled: true } : { name: line.slice(0, split), value: line.slice(split + 1), enabled: true };
  });
}

function collectAuth() {
  if (!state || !document.getElementById("authType")) return;
  const type = document.getElementById("authType").value;
  const auth = { ...(state.request.auth || {}), type };
  const value = (id) => document.getElementById(id)?.value || "";
  if (type === "bearer") auth.token = value("authToken");
  if (type === "basic" || type === "digest") {
    auth.username = value("authUser");
    auth.password = value("authPass");
  }
  if (type === "apikey") {
    auth.key = value("authKey");
    auth.value = value("authToken");
    auth.in = value("authIn") || "header";
  }
  if (type === "oauth2") {
    auth.oauth2 = {
      ...(auth.oauth2 || {}),
      grantType: value("grantType") || "client_credentials",
      accessTokenUrl: value("authUrl"),
      clientId: value("authUser"),
      clientSecret: value("authPass"),
      scope: value("authScope"),
      username: value("oauthUser") || auth.oauth2?.username,
      password: value("oauthPass") || auth.oauth2?.password,
      authorizationUrl: value("authzUrl") || auth.oauth2?.authorizationUrl,
      redirectUri: value("redirectUri") || auth.oauth2?.redirectUri,
      refreshToken: value("refreshToken") || auth.oauth2?.refreshToken,
      deviceAuthorizationUrl: value("deviceUrl") || auth.oauth2?.deviceAuthorizationUrl,
    };
  }
  if (type === "oauth1") {
    auth.oauth1 = { ...(auth.oauth1 || {}), consumerKey: value("oauth1Key"), consumerSecret: value("oauth1Secret"), token: value("oauth1Token"), tokenSecret: value("oauth1TokenSecret") };
  }
  if (type === "aws") {
    auth.aws = { ...(auth.aws || {}), accessKeyId: value("awsKey"), secretAccessKey: value("awsSecret"), region: value("awsRegion"), service: value("awsService"), sessionToken: value("awsSession") };
  }
  if (type === "azure") {
    auth.azure = { ...(auth.azure || {}), mode: value("azureMode") || "client_credentials", tenantId: value("azureTenant"), clientId: value("azureClient"), clientSecret: value("azureSecret"), scope: value("azureScope") };
  }
  if (type === "azure-storage") {
    auth.azureStorage = { account: value("storageAccount"), accountKey: value("storageKey"), sas: value("storageSas") };
  }
  if (type === "google") {
    auth.google = { ...(auth.google || {}), mode: value("googleMode") || "service_account", clientEmail: value("googleEmail"), privateKey: value("googleKey"), accessToken: value("googleToken") };
  }
  if (type === "ntlm") auth.ntlm = { username: value("authUser"), password: value("authPass"), domain: value("ntlmDomain") };
  if (type === "negotiate") auth.negotiate = { service: value("negotiateService"), token: value("authToken") };
  if (type === "jwt") auth.jwt = { ...(auth.jwt || {}), algorithm: value("jwtAlg") || "HS256", secret: value("jwtSecret") };
  if (type === "hawk") auth.hawk = { ...(auth.hawk || {}), id: value("hawkId"), key: value("hawkKey") };
  if (type === "edgegrid") auth.edgegrid = { clientToken: value("edgeClient"), clientSecret: value("edgeSecret"), accessToken: value("edgeAccess") };
  if (type === "asap") auth.asap = { issuer: value("asapIssuer"), audience: value("asapAudience"), keyId: value("asapKid"), privateKey: value("asapKey") };
  if (type === "cookie") auth.cookie = { cookie: value("authToken") };
  if (type === "custom") {
    const headers = {};
    for (const line of value("customHeaders").split("\n")) {
      const split = line.indexOf(":");
      if (split > 0) headers[line.slice(0, split).trim()] = line.slice(split + 1).trim();
    }
    auth.custom = { ...(auth.custom || {}), headers };
  }
  state.request.auth = auth;
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

vscode.postMessage({ type: "ready" });

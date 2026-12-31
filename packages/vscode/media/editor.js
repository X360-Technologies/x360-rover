const vscode = acquireVsCodeApi();
const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
let state = null;
let tab = "params";
let lastResult = null;

const methodEl = document.getElementById("method");
const urlEl = document.getElementById("url");
const panelEl = document.getElementById("panel");
const statusEl = document.getElementById("status");
const bodyEl = document.getElementById("responseBody");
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
    methodEl.value = state.request.method || "GET";
    urlEl.value = state.request.url || "";
    warnEl.textContent = msg.warning || "";
    renderPanel();
  }
  if (msg.type === "running") {
    statusEl.textContent = "Sending…";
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
});

function send() {
  collect();
  vscode.postMessage({ type: "run", data: state });
}

function collect() {
  if (!state) return;
  state.request.method = methodEl.value;
  state.request.url = urlEl.value;
}

function renderResponse(result) {
  if (!result) return;
  const ok = result.passed;
  statusEl.textContent = `${result.status ?? "No response"} · ${result.timeMs} ms · ${ok ? "Passed" : "Failed"}`;
  statusEl.className = ok ? "ok" : "bad";
  const pretty = result.response?.bodyJson
    ? JSON.stringify(result.response.bodyJson, null, 2)
    : result.response?.bodyText || result.error || "";
  const asserts = (result.assertions || [])
    .map((a) => `${a.passed ? "Passed" : "Failed"}: ${a.name}${a.error ? " — " + a.error : ""}`)
    .join("\n");
  const help = result.help
    ? `${result.help.message}\nCause: ${result.help.cause}\nFix: ${result.help.fix}\nDocs: ${result.help.docs}\n\n`
    : "";
  const text = `${help}${asserts ? asserts + "\n\n" : ""}${pretty}`;
  const query = (searchEl.value || "").toLowerCase();
  bodyEl.textContent = query ? text.split("\n").filter((line) => line.toLowerCase().includes(query)).join("\n") : text;
  const timeline = result.timeline;
  timelineEl.textContent = timeline
    ? [
        `URL: ${timeline.resolvedUrl}`,
        `Retries: ${timeline.retries}`,
        `Timings: ${JSON.stringify(timeline.timings)}`,
        `TLS: ${timeline.tls ? JSON.stringify(timeline.tls) : "not used"}`,
        `Redirects: ${(timeline.redirects || []).map((hop) => hop.status + " " + hop.url).join(" → ") || "none"}`,
        `Variables: ${(timeline.variables || []).map((item) => item.name + " from " + item.scope).join(", ") || "none"}`,
        "Headers:",
        JSON.stringify(timeline.requestHeaders || {}, null, 2),
      ].join("\n")
    : "";
}

function renderPanel() {
  if (!state) return;
  const req = state.request;
  if (tab === "params") panelEl.innerHTML = kvTable("params", req.params || []);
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
    <select id="authType">${["none", "inherit", "bearer", "basic", "digest", "apikey", "oauth2"].map((t) => `<option ${auth.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <details>
      <summary>Credentials</summary>
      <div class="field"><label for="authToken">Token or key</label><input id="authToken" value="${escapeAttr(auth.token || auth.value || "")}" /></div>
      <div class="field"><label for="authUser">Username or client id</label><input id="authUser" value="${escapeAttr(auth.username || auth.oauth2?.clientId || "")}" /></div>
      <div class="field"><label for="authPass">Password or secret</label><input id="authPass" type="password" value="${escapeAttr(auth.password || auth.oauth2?.clientSecret || "")}" /></div>
      <div class="field"><label for="authKey">API key name</label><input id="authKey" value="${escapeAttr(auth.key || "")}" /></div>
      <div class="field"><label for="authUrl">Token URL</label><input id="authUrl" value="${escapeAttr(auth.oauth2?.accessTokenUrl || "")}" /></div>
    </details>`;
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

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

vscode.postMessage({ type: "ready" });

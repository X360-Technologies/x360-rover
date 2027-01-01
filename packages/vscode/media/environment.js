const vscode = acquireVsCodeApi();
const state = { mode: "edit", entries: [], environments: [], rows: [], query: "" };

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "load") {
    Object.assign(state, msg.data);
    render();
  }
  if (msg.type === "secret") {
    const entry = state.entries.find((item) => item.name === msg.name);
    if (entry) entry.revealed = msg.value;
    render();
  }
});

function render() {
  const app = document.getElementById("app");
  if (state.mode === "compare") {
    app.innerHTML = compareHtml();
    bindCompare();
    return;
  }
  app.innerHTML = editHtml();
  bindEdit();
}

function editHtml() {
  const query = state.query.toLowerCase();
  const rows = state.entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => !query || entry.name.toLowerCase().includes(query) || (entry.description || "").toLowerCase().includes(query));
  return `<h1>${escapeHtml(state.title || "Environment")}</h1>
    <p class="muted precedence">Precedence: runtime &gt; request &gt; folder &gt; environment &gt; collection &gt; global &gt; process.env</p>
    <div class="toolbar">
      <label for="search">Search</label>
      <input id="search" value="${escapeAttr(state.query)}" />
      <button id="add">Add variable</button>
      <button id="save" class="primary">Save</button>
      <button id="importEnv">Import .env</button>
      <button id="exportEnv">Export .env.example</button>
    </div>
    <table>
      <thead><tr><th>Name</th><th>Value</th><th>Secret</th><th>Description</th><th>Enabled</th><th></th></tr></thead>
      <tbody>
        ${rows.map(({ entry, index }) => rowHtml(entry, index)).join("")}
      </tbody>
    </table>
    <h2>Bulk edit</h2>
    <p class="muted">Paste KEY=VALUE lines. Secret values are not written to YAML.</p>
    <textarea id="bulk" aria-label="Bulk KEY=VALUE lines"></textarea>
    <div class="toolbar"><button id="applyBulk">Apply lines</button></div>`;
}

function rowHtml(entry, index) {
  const value = entry.secret ? (entry.revealed || "") : (entry.value || "");
  const inputType = entry.secret && !entry.revealed ? "password" : "text";
  return `<tr>
    <td><input data-field="name" data-index="${index}" value="${escapeAttr(entry.name)}" aria-label="Name" /></td>
    <td><input data-field="value" data-index="${index}" type="${inputType}" value="${escapeAttr(value)}" aria-label="Value" ${entry.secret ? 'class="secret"' : ""} placeholder="${entry.secret ? "Stored in secret storage" : ""}" /></td>
    <td><input data-field="secret" data-index="${index}" type="checkbox" ${entry.secret ? "checked" : ""} aria-label="Secret" /></td>
    <td><input data-field="description" data-index="${index}" value="${escapeAttr(entry.description || "")}" aria-label="Description" /></td>
    <td><input data-field="enabled" data-index="${index}" type="checkbox" ${entry.enabled === false ? "" : "checked"} aria-label="Enabled" /></td>
    <td>
      ${entry.secret ? `<button data-reveal="${index}">Reveal</button><button data-copy="${index}">Copy</button>` : ""}
      <button data-remove="${index}">Remove</button>
    </td>
  </tr>`;
}

function compareHtml() {
  const heads = state.environments.map((name) => `<th>${escapeHtml(name)}</th>`).join("");
  const body = state.rows.map((row) => {
    const cells = state.environments.map((name) => {
      const value = row.values[name];
      const missing = value === null;
      const shown = row.secret ? (missing ? "" : "***") : (value || "");
      return `<td class="${missing ? "missing" : ""}">${missing ? "Missing" : escapeHtml(shown)}</td>`;
    }).join("");
    return `<tr><td>${escapeHtml(row.name)}${row.secret ? " (secret)" : ""}</td>${cells}</tr>`;
  }).join("");
  return `<h1>Compare environments</h1>
    <p class="muted">Each row is one variable. Missing values are highlighted.</p>
    <table><thead><tr><th>Variable</th>${heads}</tr></thead><tbody>${body}</tbody></table>`;
}

function bindEdit() {
  document.getElementById("search").addEventListener("input", (event) => {
    state.query = event.target.value;
    render();
  });
  document.getElementById("add").addEventListener("click", () => {
    state.entries.push({ name: "", value: "", secret: false, description: "", enabled: true });
    render();
  });
  document.getElementById("save").addEventListener("click", () => {
    for (const input of document.querySelectorAll("[data-field]")) {
      const index = Number(input.dataset.index);
      const field = input.dataset.field;
      const entry = state.entries[index];
      if (!entry) continue;
      if (field === "secret" || field === "enabled") entry[field] = input.checked;
      else entry[field] = input.value;
    }
    vscode.postMessage({ type: "save", entries: state.entries });
  });
  document.getElementById("importEnv").addEventListener("click", () => vscode.postMessage({ type: "importEnv" }));
  document.getElementById("exportEnv").addEventListener("click", () => vscode.postMessage({ type: "exportEnv" }));
  document.getElementById("applyBulk").addEventListener("click", () => {
    vscode.postMessage({ type: "bulk", text: document.getElementById("bulk").value });
  });
  for (const input of document.querySelectorAll("[data-field]")) {
    input.addEventListener("change", (event) => {
      const index = Number(event.target.dataset.index);
      const field = event.target.dataset.field;
      const entry = state.entries[index];
      if (field === "secret" || field === "enabled") entry[field] = event.target.checked;
      else entry[field] = event.target.value;
    });
  }
  for (const button of document.querySelectorAll("[data-remove]")) {
    button.addEventListener("click", () => {
      state.entries.splice(Number(button.dataset.remove), 1);
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-reveal]")) {
    button.addEventListener("click", () => {
      const entry = state.entries[Number(button.dataset.reveal)];
      vscode.postMessage({ type: "reveal", name: entry.name });
    });
  }
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", () => {
      const entry = state.entries[Number(button.dataset.copy)];
      vscode.postMessage({ type: "copySecret", name: entry.name });
    });
  }
}

function bindCompare() {}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

vscode.postMessage({ type: "ready" });

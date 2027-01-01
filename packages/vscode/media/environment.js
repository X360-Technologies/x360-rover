const vscode = acquireVsCodeApi();
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const state = {
  mode: "edit",
  title: "Environment",
  entries: [],
  environments: [],
  rows: [],
  query: "",
  dirty: false,
  autoSave: "off",
  active: "",
  editing: null,
};
let saveTimer;

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "load") {
    const keepDirty = state.dirty && msg.data.preserveDraft;
    if (!keepDirty) Object.assign(state, msg.data, { dirty: false, editing: null });
    else Object.assign(state, { autoSave: msg.data.autoSave, active: msg.data.active });
    render();
  }
  if (msg.type === "secret") {
    const entry = state.entries.find((item) => item.name === msg.name);
    if (entry) {
      entry.revealed = msg.value;
      entry.value = msg.value;
    }
    if (state.editing?.secret) state.editing.value = msg.value;
    render();
  }
  if (msg.type === "saved") {
    state.dirty = false;
    render();
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveNow();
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
  const body = state.entries.length === 0
    ? `<div class="empty"><p>This environment has no variables.</p><div class="toolbar"><button class="primary" id="addFirst">Add your first variable</button><button id="importEnv">Import .env</button></div></div>`
    : `<div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Value</th><th>Secret</th><th>Description</th><th>Enabled</th><th></th></tr></thead>
        <tbody>${rows.map(({ entry, index }) => rowHtml(entry, index)).join("")}</tbody>
      </table></div>`;
  return `<div class="header"><h1>${escapeHtml(state.title || "Environment")}${state.dirty ? " \u25cf" : ""}</h1>
      <div class="actions">
        <button class="icon" id="save" title="Save (Ctrl+S)" aria-label="Save"><span class="codicon codicon-save"></span></button>
        <button id="add">Add variable</button>
        <button id="importEnv">Import .env</button>
        <button id="exportEnv">Export .env.example</button>
      </div></div>
    <p class="muted precedence">Precedence: runtime &gt; request &gt; folder &gt; environment &gt; collection &gt; global &gt; process.env</p>
    <div class="toolbar"><label for="search">Search</label><input class="field" id="search" value="${escapeAttr(state.query)}" /></div>
    ${body}
    <h2>Bulk edit</h2>
    <p class="muted">Paste KEY=VALUE lines. Secret values stay in secret storage.</p>
    <textarea id="bulk" aria-label="Bulk KEY=VALUE lines"></textarea>
    <div class="toolbar"><button id="applyBulk">Apply lines</button></div>`;
}

function rowHtml(entry, index) {
  const problem = validateEntry(entry, index);
  const revealed = Boolean(entry.revealed);
  const value = entry.secret ? (revealed ? entry.value || "" : "") : (entry.value || "");
  const inputType = entry.secret && !revealed ? "password" : "text";
  return `<tr>
    <td><input class="field ${problem ? "invalid" : ""}" data-field="name" data-index="${index}" value="${escapeAttr(entry.name)}" aria-label="Name" />${problem ? `<div class="error">${escapeHtml(problem)}</div>` : ""}</td>
    <td><input class="field" data-field="value" data-index="${index}" type="${inputType}" value="${escapeAttr(value)}" aria-label="Value" title="${escapeAttr(entry.secret ? "Secret value" : entry.value || "")}" placeholder="${entry.secret ? "Stored in secret storage" : ""}" /></td>
    <td><label class="toggle"><input data-field="secret" data-index="${index}" type="checkbox" ${entry.secret ? "checked" : ""} /> Secret</label></td>
    <td><input class="field" data-field="description" data-index="${index}" value="${escapeAttr(entry.description || "")}" aria-label="Description" title="${escapeAttr(entry.description || "")}" /></td>
    <td><label class="toggle"><input data-field="enabled" data-index="${index}" type="checkbox" ${entry.enabled === false ? "" : "checked"} /> Enabled</label></td>
    <td class="actions">
      ${entry.secret ? `<button class="icon" data-reveal="${index}" title="${revealed ? "Hide" : "Reveal"}" aria-label="${revealed ? "Hide" : "Reveal"}"><span class="codicon ${revealed ? "codicon-eye-closed" : "codicon-eye"}"></span></button>
      <button class="icon" data-copy="${index}" title="Copy" aria-label="Copy"><span class="codicon codicon-copy"></span></button>` : ""}
      <button class="icon" data-remove="${index}" title="Remove" aria-label="Remove"><span class="codicon codicon-trash"></span></button>
    </td>
  </tr>`;
}

function compareHtml() {
  if (!state.environments.length) {
    return `<div class="empty"><p>This collection has no environments.</p><div class="toolbar"><button class="primary" id="createEnv">Create environment</button></div></div>`;
  }
  const heads = state.environments.map((name) => `<th>
      <div class="env-head">
        <span>${escapeHtml(name)}${name === state.active ? " \u00b7 Active" : ""}</span>
        <button class="icon" data-active="${escapeAttr(name)}" title="Set active" aria-label="Set ${escapeAttr(name)} active"><span class="codicon codicon-check"></span></button>
        <button class="icon" data-duplicate="${escapeAttr(name)}" title="Duplicate" aria-label="Duplicate ${escapeAttr(name)}"><span class="codicon codicon-copy"></span></button>
      </div>
    </th>`).join("");
  const body = state.rows.map((row) => {
    const cells = state.environments.map((name) => cellHtml(row, name)).join("");
    return `<tr><td>${escapeHtml(row.name)}${row.secret ? " (secret)" : ""}</td>${cells}</tr>`;
  }).join("");
  return `<div class="header"><h1>Compare environments${state.dirty ? " \u25cf" : ""}</h1></div>
    <p class="muted">Click a cell to edit it. Missing values can be set in place.</p>
    <div class="table-wrap"><table><thead><tr><th>Variable</th>${heads}</tr></thead><tbody>${body}
      <tr><td><input class="field" id="newVar" placeholder="Add variable" aria-label="Add variable to all environments" /></td>
      ${state.environments.map(() => "<td></td>").join("")}</tr>
    </tbody></table></div>`;
}

function cellHtml(row, name) {
  const value = row.values[name];
  const missing = value === null;
  const editing = state.editing && state.editing.name === row.name && state.editing.environment === name;
  if (editing) {
    const type = row.secret ? "password" : "text";
    return `<td><input class="field" id="cellEditor" type="${type}" value="${escapeAttr(state.editing.value || "")}" aria-label="${escapeAttr(row.name)} in ${escapeAttr(name)}" /></td>`;
  }
  const shown = missing ? "+ Set value" : row.secret ? "********" : value || "";
  return `<td class="${missing ? "missing" : ""}"><button class="cell" data-edit="${escapeAttr(row.name)}" data-env="${escapeAttr(name)}" title="${escapeAttr(missing ? "Set value" : row.secret ? "Secret value" : value || "")}"><span class="value">${escapeHtml(shown)}</span></button></td>`;
}

function bindEdit() {
  document.getElementById("search")?.addEventListener("input", (event) => {
    state.query = event.target.value;
    render();
    document.getElementById("search")?.focus();
  });
  document.getElementById("add")?.addEventListener("click", addRow);
  document.getElementById("addFirst")?.addEventListener("click", addRow);
  document.getElementById("save")?.addEventListener("click", saveNow);
  document.getElementById("importEnv")?.addEventListener("click", () => vscode.postMessage({ type: "importEnv" }));
  document.getElementById("exportEnv")?.addEventListener("click", () => vscode.postMessage({ type: "exportEnv" }));
  document.getElementById("applyBulk")?.addEventListener("click", () => {
    vscode.postMessage({ type: "bulk", text: document.getElementById("bulk").value });
  });
  for (const input of document.querySelectorAll("[data-field]")) {
    input.addEventListener("input", onField);
    input.addEventListener("change", onField);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        collectFields();
        addRow();
      }
    });
  }
  for (const button of document.querySelectorAll("[data-remove]")) {
    button.addEventListener("click", () => {
      state.entries.splice(Number(button.dataset.remove), 1);
      markDirty();
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-reveal]")) {
    button.addEventListener("click", () => {
      const entry = state.entries[Number(button.dataset.reveal)];
      if (entry.revealed) {
        entry.revealed = "";
        render();
      } else vscode.postMessage({ type: "reveal", name: entry.name });
    });
  }
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", () => {
      const entry = state.entries[Number(button.dataset.copy)];
      vscode.postMessage({ type: "copySecret", name: entry.name });
    });
  }
}

function bindCompare() {
  document.getElementById("createEnv")?.addEventListener("click", () => vscode.postMessage({ type: "createEnvironment" }));
  for (const button of document.querySelectorAll("[data-edit]")) {
    button.addEventListener("click", () => {
      const row = state.rows.find((item) => item.name === button.dataset.edit);
      const current = row?.values[button.dataset.env];
      state.editing = {
        name: button.dataset.edit,
        environment: button.dataset.env,
        secret: Boolean(row?.secret),
        value: current && current !== null && !row.secret ? current : "",
      };
      render();
      const editor = document.getElementById("cellEditor");
      editor?.focus();
      if (row?.secret) vscode.postMessage({ type: "revealCompare", name: row.name, environment: button.dataset.env });
    });
  }
  const editor = document.getElementById("cellEditor");
  editor?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitCell(editor.value);
    }
    if (event.key === "Escape") {
      state.editing = null;
      render();
    }
  });
  editor?.addEventListener("blur", () => commitCell(editor.value));
  for (const button of document.querySelectorAll("[data-active]")) {
    button.addEventListener("click", () => vscode.postMessage({ type: "setActive", name: button.dataset.active }));
  }
  for (const button of document.querySelectorAll("[data-duplicate]")) {
    button.addEventListener("click", () => vscode.postMessage({ type: "duplicate", name: button.dataset.duplicate }));
  }
  document.getElementById("newVar")?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const name = event.target.value.trim();
    const problem = validateName(name, state.rows.map((row) => row.name));
    if (problem) {
      event.target.classList.add("invalid");
      event.target.title = problem;
      return;
    }
    vscode.postMessage({ type: "addVariable", name });
  });
}

function commitCell(value) {
  if (!state.editing) return;
  const edit = state.editing;
  state.editing = null;
  vscode.postMessage({ type: "setCompareValue", name: edit.name, environment: edit.environment, value, secret: edit.secret });
}

function onField(event) {
  const index = Number(event.target.dataset.index);
  const field = event.target.dataset.field;
  const entry = state.entries[index];
  if (!entry) return;
  if (field === "secret" || field === "enabled") entry[field] = event.target.checked;
  else entry[field] = event.target.value;
  if (field === "value" && entry.secret) entry.revealed = event.target.value;
  markDirty();
  if (field === "name" || field === "secret") render();
}

function collectFields() {
  for (const input of document.querySelectorAll("[data-field]")) {
    const entry = state.entries[Number(input.dataset.index)];
    if (!entry) continue;
    if (input.dataset.field === "secret" || input.dataset.field === "enabled") entry[input.dataset.field] = input.checked;
    else entry[input.dataset.field] = input.value;
  }
}

function addRow() {
  collectFields();
  state.entries.push({ name: "", value: "", secret: false, description: "", enabled: true });
  markDirty();
  render();
  const names = document.querySelectorAll('[data-field="name"]');
  names[names.length - 1]?.focus();
}

function markDirty() {
  state.dirty = true;
  vscode.postMessage({ type: "dirty", entries: state.entries });
  if (state.autoSave && state.autoSave !== "off") {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 500);
  }
}

function saveNow() {
  collectFields();
  const problems = state.entries.map((entry, index) => validateEntry(entry, index)).filter(Boolean);
  if (problems.length) {
    render();
    return;
  }
  vscode.postMessage({ type: "save", entries: state.entries });
}

function validateEntry(entry, index) {
  return validateName(entry.name, state.entries.map((item, i) => (i === index ? "" : item.name)));
}

function validateName(name, others) {
  if (!name) return "Name is required.";
  if (!NAME.test(name)) return "Use letters, numbers, dots, dashes, or underscores.";
  if (others.includes(name)) return "This name is already used.";
  return "";
}

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

vscode.postMessage({ type: "ready" });

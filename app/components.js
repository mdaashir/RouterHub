// Components — render from dm:state snapshot

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

function formatPorts(hostPorts) {
  if (!hostPorts || Object.keys(hostPorts).length === 0) return "—";
  return Object.entries(hostPorts)
    .map(([name, port]) => `${escapeHtml(name)}: ${escapeHtml(port)}`)
    .join(" · ");
}

function renderInstances(state) {
  const grid = document.getElementById("instancesGrid");
  if (!grid) return;
  const instances = state.instances ?? [];
  if (instances.length === 0) {
    grid.innerHTML = `
      <div class="dm-empty">
        <span class="material-symbols-outlined" style="font-size:2rem;display:block;margin-bottom:0.5rem;">deployed_code</span>
        No instances yet.<br>Create a local or remote Instance to get started.
      </div>`;
    return;
  }
  grid.innerHTML = instances.map((inst) => {
    const routerLabel = inst.routerId ?? "router";
    const name = inst.name ?? inst.id ?? "Instance";
    return `
      <div class="dm-card" data-instance-id="${escapeHtml(inst.id)}">
        <div class="dm-card-visual">
          <div class="dm-card-version-text">${escapeHtml(name)}</div>
        </div>
        <div class="dm-card-body">
          <div class="dm-card-title">${escapeHtml(name)}</div>
          <div class="dm-card-meta">
            <span>Router: ${escapeHtml(routerLabel)}</span>
            <span>Version: ${escapeHtml(inst.imageTag ?? "—")}</span>
            <span>Ports: ${formatPorts(inst.hostPorts)}</span>
          </div>
        </div>
        <div class="dm-card-footer">
          <span class="status ${inst.running ? "status-running" : "status-stopped"}">${inst.running ? "Running" : "Stopped"}</span>
          <div class="dm-card-actions">
            ${inst.running
              ? `<button class="button button-small" onclick="dockerManagerActions.stopInstance('${escapeHtml(inst.id)}')">Stop</button>`
              : `<button class="button button-small" onclick="dockerManagerActions.startInstance('${escapeHtml(inst.id)}')">Start</button>`}
            <button class="button button-small" onclick="dockerManagerActions.restartInstance('${escapeHtml(inst.id)}')">Restart</button>
            ${inst.uiUrl ? `<button class="button button-small confirm" onclick="dockerManagerActions.openUI('${escapeHtml(inst.id)}')">Open UI</button>` : ""}
            <button class="button button-small" onclick="dockerManagerActions.cloneInstance('${escapeHtml(inst.id)}')">Clone</button>
            <button class="button button-small" onclick="renameFromPrompt('${escapeHtml(inst.id)}', '${escapeHtml(inst.name ?? "Instance")}')">Rename</button>
            <button class="button button-small" onclick="dockerManagerActions.showLogs('${escapeHtml(inst.id)}')">Logs</button>
            <button class="button button-small cancel" onclick="dockerManagerActions.deleteInstance('${escapeHtml(inst.id)}')">Delete</button>
          </div>
        </div>
      </div>`;
  }).join("");
}

function renderVersions(state) {
  const container = document.getElementById("versionsContent");
  if (!container) return;
  const versions = state.versions ?? {};
  const entries = Object.entries(versions);
  if (entries.length === 0) {
    container.innerHTML = `<div class="dm-empty">No versions installed.</div>`;
    return;
  }
  container.innerHTML = entries.map(([routerId, imgs]) => {
    const items = imgs.map((v) => `
      <div class="item">
        <div>
          <div class="item-title">${escapeHtml(v.tag)}</div>
          <div class="item-meta">${escapeHtml(v.id?.slice(0, 12) ?? "")}</div>
        </div>
        <div class="item-actions">
          <button class="button button-small cancel" onclick="dockerManagerActions.removeImage('${escapeHtml(routerId)}', '${escapeHtml(v.tag)}')">Remove</button>
        </div>
      </div>
    `).join("");
    return `<h2 style="font-size:0.95rem;font-weight:600;margin:1rem 0 0.5rem;">${escapeHtml(routerId)}</h2><div style="display:grid;gap:0.5rem;">${items || '<div class="dm-empty">No images installed.</div>'}</div>`;
  }).join("");
}

function renderRemote(state) {
  const container = document.getElementById("remoteContent");
  if (!container) return;
  const remote = state.remoteInstances ?? [];
  if (remote.length === 0) {
    container.innerHTML = `<div class="dm-empty">No remote instances saved.</div>`;
    return;
  }
  container.innerHTML = `<div style="display:grid;gap:0.5rem;">${remote.map((r) => `
    <div class="item">
      <div>
        <div class="item-title">${escapeHtml(r.name)}</div>
        <div class="item-meta">${escapeHtml(r.url)}</div>
      </div>
      <div class="item-actions">
        <button class="button button-small cancel" onclick="dockerManagerActions.deleteRemoteInstance('${escapeHtml(r.id)}')">Remove</button>
      </div>
    </div>
  `).join("")}</div>`;
}

function renderSettings(state) {
  const container = document.getElementById("settingsContent");
  if (!container) return;
  const settings = state.settings ?? {};
  container.innerHTML = `
    <div style="display:grid;gap:1rem;margin-top:1rem;">
      <div class="dm-field">
        <label class="dm-field-label">Retention count</label>
        <input class="dm-text-input" id="settingRetention" type="number" min="0" value="${escapeHtml(settings.retentionCount ?? 2)}" style="max-width:12rem;" />
      </div>
      <div style="display:flex;gap:0.5rem;">
        <button class="button confirm" onclick="saveSettings()">Save</button>
      </div>
    </div>`;
}

async function saveSettings() {
  const retentionCount = parseInt(document.getElementById("settingRetention")?.value ?? "2", 10);
  if (!Number.isInteger(retentionCount) || retentionCount < 0) {
    showToast("error", "Retention count must be zero or greater.");
    return;
  }
  try {
    const res = await window.dockerManagerAPI?.setSettings?.({ retentionCount });
    if (res && typeof res === "object" && typeof res.message === "string") {
      showToast("error", res.message);
      return;
    }
    showToast("success", "Settings saved.");
    await window.dockerManagerActions?.refresh?.();
  } catch (e) {
    showToast("error", e?.message ?? "Failed to save settings");
  }
}

// ── Runtime pill ───────────────────────────────────────────────────
function renderRuntimePill(state) {
  const pill = document.getElementById("runtimePill");
  if (!pill) return;
  pill.textContent = state.dockerAvailable ? "Docker ready" : "Docker unavailable";
  pill.className = `status ${state.dockerAvailable ? "status-running" : "status-stopped"}`;
}

// ── Subscribe to state events ──────────────────────────────────────
function render(state) {
  renderInstances(state);
  renderVersions(state);
  renderRemote(state);
  renderSettings(state);
  renderRuntimePill(state);
}

window.addEventListener("dm:state", (e) => render(e.detail));
if (window.__dmLastState) render(window.__dmLastState);

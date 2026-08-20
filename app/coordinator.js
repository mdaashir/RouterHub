// Coordinator — subscribes to preload events, calls refresh, renders

const api = window.dockerManagerAPI;
const electron = window.electronAPI;
const store = window.dockerManagerStore;

function isErrorResponse(obj) {
  return obj && typeof obj === "object" && typeof obj.message === "string";
}

// ── Toast system ───────────────────────────────────────────────────
function toastIcon(type) {
  if (type === "error") return "error";
  if (type === "success") return "check_circle";
  if (type === "warning") return "warning";
  return "info";
}

function showToast(type, message, title = "") {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const toast = document.createElement("div");
  toast.className = `dm-toast ${type}`;
  toast.innerHTML = `
    <span class="material-symbols-outlined dm-toast-icon">${toastIcon(type)}</span>
    <div>
      ${title ? `<div class="dm-toast-title">${escapeHtml(title)}</div>` : ""}
      <div class="dm-toast-message">${escapeHtml(message)}</div>
    </div>
    <button class="dm-toast-dismiss" onclick="this.closest('.dm-toast').remove()">
      <span class="material-symbols-outlined" style="font-size:1rem;">close</span>
    </button>
  `;
  stack.appendChild(toast);
  setTimeout(() => toast.remove(), type === "error" ? 8000 : 4000);
}

// ── Refresh state from shell ───────────────────────────────────────
async function refresh() {
  if (!api) {
    store.dockerAvailable = false;
    store.stateLoaded = true;
    emitState();
    return;
  }
  store.loading = true;
  emitState();
  try {
    const state = await api.getState();
    if (isErrorResponse(state)) {
      showToast("error", state.message, "Docker Manager");
    } else {
      store.instances = state.instances ?? [];
      store.remoteInstances = state.remoteInstances ?? [];
      store.versions = state.versions ?? {};
      store.settings = state.settings ?? {};
      store.operations = state.operations ?? [];
      store.banner = { type: "", message: "" };
    }
    const runtimes = await api.getRuntimes();
    if (runtimes && runtimes.endpoints) {
      store.dockerAvailable = runtimes.endpoints.some((e) => e.reachable);
    }
  } catch (e) {
    showToast("error", e?.message ?? "Failed to load state", "Docker Manager");
  } finally {
    store.loading = false;
    store.stateLoaded = true;
    emitState();
  }
}

// ── Subscribe to preload events ────────────────────────────────────
function initSubscriptions() {
  if (electron?.onStateChanged) {
    electron.onStateChanged(() => refresh());
  }
  if (electron?.onProgress) {
    electron.onProgress((progress) => {
      store.progress = progress && typeof progress === "object" ? progress : null;
      emitState();
    });
  }
}

// ── Navigation ─────────────────────────────────────────────────────
function switchTab(tab) {
  store.activeTab = tab;
  emitState();
  document.querySelectorAll(".dm-tab-content").forEach((el) => {
    el.classList.toggle("active", el.dataset.tab === tab);
  });
  document.querySelectorAll(".dm-nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.tab === tab);
  });
}

// ── Action facade ──────────────────────────────────────────────────
window.dockerManagerActions = {
  refresh,
  async createInstance(routerId) {
    try {
      const res = await api.createInstance(routerId);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", `Instance created.`, routerId);
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to create instance");
    }
  },
  async startInstance(id) {
    try {
      const res = await api.startInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to start");
    }
  },
  async stopInstance(id) {
    try {
      const res = await api.stopInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to stop");
    }
  },
  async restartInstance(id) {
    try {
      const res = await api.restartInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to restart");
    }
  },
  async deleteInstance(id) {
    try {
      const res = await api.deleteInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Instance deleted.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to delete");
    }
  },
  async openUI(id) {
    try {
      const res = await api.openUI(id);
      if (isErrorResponse(res)) showToast("error", res.message);
    } catch (e) {
      showToast("error", e?.message ?? "Failed to open UI");
    }
  },
  async installVersion(routerId, tag) {
    try {
      const res = await api.installVersion(routerId, tag);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("info", `Installing ${tag}...`, routerId);
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to install");
    }
  },
  async removeImage(routerId, tag) {
    try {
      const res = await api.removeImage(routerId, tag);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", `Removed ${tag}.`, routerId);
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to remove image");
    }
  },
  async deleteRemoteInstance(id) {
    try {
      const res = await api.deleteRemoteInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Remote instance removed.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to remove remote instance");
    }
  },
  async cloneInstance(id) {
    try {
      const res = await api.cloneInstance(id);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Instance cloned.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to clone instance");
    }
  },
  async renameInstance(id, name) {
    try {
      const res = await api.renameInstance(id, name);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Instance renamed.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to rename instance");
    }
  },
  async showLogs(id) {
    try {
      const logs = await api.getInstanceLogs(id);
      if (isErrorResponse(logs)) { showToast("error", logs.message); return; }
      window.alert(String(logs || "No logs available."));
    } catch (e) {
      showToast("error", e?.message ?? "Failed to load logs");
    }
  },
};

function showDialog(title, fields, onSubmit) {
  const root = document.getElementById("dialogRoot");
  if (!root) return;
  root.innerHTML = `
    <div class="dm-dialog-backdrop">
      <form class="dm-dialog" id="dmDialogForm">
        <h2>${escapeHtml(title)}</h2>
        ${fields.map((field) => `<label class="dm-field-label">${escapeHtml(field.label)}${field.type === "select"
          ? `<select class="dm-text-input" name="${escapeHtml(field.name)}">${field.options.map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}</select>`
          : `<input class="dm-text-input" name="${escapeHtml(field.name)}" type="${escapeHtml(field.type ?? "text")}" value="${escapeHtml(field.value ?? "")}" required />`}</label>`).join("")}
        <div class="dm-dialog-actions"><button type="button" class="button" id="dmDialogCancel">Cancel</button><button type="submit" class="button confirm">Continue</button></div>
      </form>
    </div>`;
  const form = document.getElementById("dmDialogForm");
  document.getElementById("dmDialogCancel")?.addEventListener("click", () => { root.innerHTML = ""; });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    root.innerHTML = "";
    await onSubmit(values);
  });
}

function createLocalInstance() {
  showDialog("Create local instance", [
    { name: "routerId", label: "Router", type: "select", options: [{ value: "9router", label: "9router" }, { value: "omniroute", label: "OmniRoute" }] },
    { name: "name", label: "Name", value: "" },
  ], async (values) => {
    try {
      const res = await api.createInstance(values.routerId, { name: values.name || undefined });
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Instance created.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to create instance");
    }
  });
}

function addRemoteInstance() {
  showDialog("Add remote instance", [
    { name: "url", label: "URL", type: "url" },
    { name: "name", label: "Display name" },
  ], async (values) => {
    try {
      const res = await api.saveRemoteInstance(values.url.trim(), values.name.trim() || undefined);
      if (isErrorResponse(res)) { showToast("error", res.message); return; }
      showToast("success", "Remote instance added.");
      await refresh();
    } catch (e) {
      showToast("error", e?.message ?? "Failed to add remote instance");
    }
  });
}

function renameFromPrompt(id, currentName) {
  showDialog("Rename instance", [{ name: "name", label: "Name", value: currentName }], async (values) => {
    if (values.name?.trim()) await window.dockerManagerActions.renameInstance(id, values.name.trim());
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

// ── Init ───────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-tab]").forEach((el) => {
    if (el.classList.contains("dm-nav-item")) {
      el.addEventListener("click", () => switchTab(el.dataset.tab));
    }
  });
  initSubscriptions();
  document.getElementById("btnAddInstance")?.addEventListener("click", createLocalInstance);
  document.getElementById("btnAddRemote")?.addEventListener("click", addRemoteInstance);
  refresh();
});

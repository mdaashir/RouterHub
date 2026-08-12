import { app, BrowserWindow, ipcMain, shell } from "electron";
import * as path from "path";

// Electron main process. Owns windows, IPC, and the Docker Manager bridge.

let mainWindow: BrowserWindow | null = null;

// ── IPC channels (whitelist) ──────────────────────────────────────────
const IPC = {
  APP_INFO: "app:info",
  OPEN_EXTERNAL: "app:open-external",
  GET_STATE: "docker:get-state",
  GET_RUNTIMES: "docker:get-runtimes",
  START_RUNTIME: "docker:start-runtime",
  SETUP_RUNTIME: "docker:setup-runtime",
  PICK_RUNTIME: "docker:pick-runtime",
  GET_RELEASES: "docker:get-releases",
  INSTALL_VERSION: "docker:install-version",
  REMOVE_IMAGE: "docker:remove-image",
  CREATE_INSTANCE: "docker:create-instance",
  START_INSTANCE: "docker:start-instance",
  STOP_INSTANCE: "docker:stop-instance",
  RESTART_INSTANCE: "docker:restart-instance",
  DELETE_INSTANCE: "docker:delete-instance",
  CLONE_INSTANCE: "docker:clone-instance",
  RENAME_INSTANCE: "docker:rename-instance",
  OPEN_UI: "docker:open-ui",
  GET_LOGS: "docker:get-logs",
  SAVE_REMOTE: "docker:save-remote",
  DELETE_REMOTE: "docker:delete-remote",
  SET_SETTINGS: "docker:set-settings",
} as const;

function getAppInfo() {
  return {
    name: "Router Launcher",
    version: app.getVersion(),
    platform: process.platform,
    isDev: !app.isPackaged,
  };
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 600,
    title: "Router Launcher",
    backgroundColor: "#0a0c10",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }: { url: string }) => {
    if (/^https?:/.test(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" as const };
  });

  const appPath = path.join(__dirname, "..", "app", "index.html");
  mainWindow.loadFile(appPath).catch(() => {
    mainWindow?.loadFile(path.join(__dirname, "loading.html"));
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// ── IPC validation helpers ────────────────────────────────────────────
function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

function validateRouterId(routerId: unknown): string {
  const id = requireString(routerId, "router id");
  if (!/^[a-z0-9-]+$/.test(id)) {
    throw new Error("Invalid router id");
  }
  return id;
}

function validateTag(tag: unknown): string {
  const t = requireString(tag, "tag");
  if (t.length > 128) {
    throw new Error("Tag too long");
  }
  return t;
}

function validateInstanceId(id: unknown): string {
  return requireString(id, "instance id");
}

// ── IPC handlers (all return promises, structured errors) ──────────────
function registerIpc(): void {
  ipcMain.handle(IPC.APP_INFO, () => getAppInfo());

  ipcMain.handle(IPC.OPEN_EXTERNAL, (_event, url: unknown) => {
    const u = requireString(url, "url");
    const parsed = new URL(u);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Only http(s) URLs allowed");
    }
    shell.openExternal(u);
    return { ok: true };
  });

  // These are stubs that will be wired to DockerManager later
  ipcMain.handle(IPC.GET_STATE, async () => {
    return { routers: {}, versions: {}, instances: [], remoteInstances: [], settings: {}, operations: [] };
  });
  ipcMain.handle(IPC.GET_RUNTIMES, async () => ({ endpoints: [], preferred: "default" }));
  ipcMain.handle(IPC.START_RUNTIME, async () => ({ ok: false }));
  ipcMain.handle(IPC.SETUP_RUNTIME, async () => ({ ok: false, status: "unavailable" }));
  ipcMain.handle(IPC.PICK_RUNTIME, async (_event, id: unknown) => {
    requireString(id, "runtime id");
    return { ok: true };
  });
  ipcMain.handle(IPC.GET_RELEASES, async (_event, routerId: unknown) => {
    validateRouterId(routerId);
    return { releases: [], tags: [] };
  });
  ipcMain.handle(IPC.INSTALL_VERSION, async (_event, routerId: unknown, tag: unknown) => {
    validateRouterId(routerId);
    validateTag(tag);
    return { opId: "stub" };
  });
  ipcMain.handle(IPC.REMOVE_IMAGE, async (_event, routerId: unknown, tag: unknown) => {
    validateRouterId(routerId);
    validateTag(tag);
    return { ok: true };
  });
  ipcMain.handle(IPC.CREATE_INSTANCE, async (_event, routerId: unknown) => {
    validateRouterId(routerId);
    return { opId: "stub", instanceId: "stub" };
  });
  ipcMain.handle(IPC.START_INSTANCE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true };
  });
  ipcMain.handle(IPC.STOP_INSTANCE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true };
  });
  ipcMain.handle(IPC.RESTART_INSTANCE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true };
  });
  ipcMain.handle(IPC.DELETE_INSTANCE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true };
  });
  ipcMain.handle(IPC.CLONE_INSTANCE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { opId: "stub" };
  });
  ipcMain.handle(IPC.RENAME_INSTANCE, async (_event, id: unknown, name: unknown) => {
    validateInstanceId(id);
    requireString(name, "name");
    return { ok: true };
  });
  ipcMain.handle(IPC.OPEN_UI, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true, url: "" };
  });
  ipcMain.handle(IPC.GET_LOGS, async (_event, id: unknown) => {
    validateInstanceId(id);
    return "";
  });
  ipcMain.handle(IPC.SAVE_REMOTE, async (_event, opts: unknown) => {
    const o = opts as Record<string, unknown>;
    requireString(o?.url, "url");
    return { ok: true };
  });
  ipcMain.handle(IPC.DELETE_REMOTE, async (_event, id: unknown) => {
    validateInstanceId(id);
    return { ok: true };
  });
  ipcMain.handle(IPC.SET_SETTINGS, async () => ({ ok: true }));
}

// ── App lifecycle ─────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpc();
    createMainWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
}

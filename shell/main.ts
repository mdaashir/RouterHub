import { app, BrowserWindow, ipcMain, shell, safeStorage } from "electron";
import * as path from "path";
import { StateStore } from "./state_store";
import { ReleasesClient } from "./releases_client";
import { DockerManager, type ListenerEvent } from "./docker_manager";
import { toErrorResponse } from "./docker_manager/errors";

// Electron main process. Owns windows, IPC, and the Docker Manager bridge.

let mainWindow: BrowserWindow | null = null;
let dockerManager: DockerManager;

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

  const appRoot = path.join(__dirname, "..", "..");
  const appPath = path.join(appRoot, "app", "index.html");
  const loadingPath = path.join(appRoot, "shell", "loading.html");
  mainWindow.loadFile(appPath).catch(() => {
    mainWindow?.loadFile(loadingPath);
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// ── IPC validation helpers ────────────────────────────────────────────
function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) {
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
  const value = requireString(id, "instance id");
  if (!/^[a-f0-9-]{12,64}$/i.test(value)) {
    throw new Error("Invalid instance id");
  }
  return value;
}

function validateSettingsPatch(patch: unknown): Record<string, unknown> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Invalid settings");
  }
  const input = patch as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  if ("retentionCount" in input) {
    if (!Number.isInteger(input.retentionCount) || (input.retentionCount as number) < 0) {
      throw new Error("Invalid retention count");
    }
    result.retentionCount = input.retentionCount;
  }
  return result;
}

function validateCreateOptions(options: unknown): { name?: string; tag?: string; ports?: Record<string, number> } {
  if (options === undefined) return {};
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Invalid instance options");
  }
  const input = options as Record<string, unknown>;
  const result: { name?: string; tag?: string; ports?: Record<string, number> } = {};
  if (input.name !== undefined) result.name = requireString(input.name, "instance name");
  if (input.tag !== undefined) result.tag = validateTag(input.tag);
  if (input.ports !== undefined) {
    if (!input.ports || typeof input.ports !== "object" || Array.isArray(input.ports)) {
      throw new Error("Invalid ports");
    }
    const ports: Record<string, number> = {};
    for (const [name, value] of Object.entries(input.ports as Record<string, unknown>)) {
      if (!Number.isInteger(value)) throw new Error(`Invalid port for ${name}`);
      ports[name] = value as number;
    }
    result.ports = ports;
  }
  return result;
}

// ── IPC handlers (wired to DockerManager) ─────────────────────────────
function registerHandler(channel: string, handler: Parameters<typeof ipcMain.handle>[1]): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await handler(event, ...args);
    } catch (err) {
      throw toErrorResponse(err);
    }
  });
}

function registerIpc(): void {
  registerHandler(IPC.APP_INFO, () => getAppInfo());

  registerHandler(IPC.OPEN_EXTERNAL, (_event, url: unknown) => {
    const u = requireString(url, "url");
    const parsed = new URL(u);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Only http(s) URLs allowed");
    }
    shell.openExternal(u);
    return { ok: true };
  });

  registerHandler(IPC.GET_STATE, () => dockerManager.getState());
  registerHandler(IPC.GET_RUNTIMES, () => dockerManager.getRuntimes());
  registerHandler(IPC.START_RUNTIME, () => dockerManager.startRuntime());
  registerHandler(IPC.SETUP_RUNTIME, () => dockerManager.setupRuntime());
  registerHandler(IPC.PICK_RUNTIME, (_event, id: unknown) => dockerManager.pickRuntime(requireString(id, "runtime id")));

  registerHandler(IPC.GET_RELEASES, (_event, routerId: unknown) =>
    dockerManager.getReleases(validateRouterId(routerId)));
  registerHandler(IPC.INSTALL_VERSION, (_event, routerId: unknown, tag: unknown) =>
    dockerManager.installVersion(validateRouterId(routerId), validateTag(tag)));
  registerHandler(IPC.REMOVE_IMAGE, (_event, routerId: unknown, tag: unknown) =>
    dockerManager.removeImage(validateRouterId(routerId), validateTag(tag)));

  registerHandler(IPC.CREATE_INSTANCE, (_event, routerId: unknown, options: unknown) =>
    dockerManager.createInstance(validateRouterId(routerId), validateCreateOptions(options)));
  registerHandler(IPC.START_INSTANCE, (_event, id: unknown) =>
    dockerManager.startInstance(validateInstanceId(id)));
  registerHandler(IPC.STOP_INSTANCE, (_event, id: unknown) =>
    dockerManager.stopInstance(validateInstanceId(id)));
  registerHandler(IPC.RESTART_INSTANCE, (_event, id: unknown) =>
    dockerManager.restartInstance(validateInstanceId(id)));
  registerHandler(IPC.DELETE_INSTANCE, (_event, id: unknown) =>
    dockerManager.deleteInstance(validateInstanceId(id)));
  registerHandler(IPC.CLONE_INSTANCE, (_event, id: unknown) =>
    dockerManager.cloneInstance(validateInstanceId(id)));
  registerHandler(IPC.RENAME_INSTANCE, (_event, id: unknown, name: unknown) =>
    dockerManager.renameInstance(validateInstanceId(id), requireString(name, "name")));
  registerHandler(IPC.OPEN_UI, async (_event, id: unknown) => {
    const inst = await dockerManager.findInstance(validateInstanceId(id));
    if (!inst.uiUrl) throw new Error("No UI URL for instance");
    shell.openExternal(inst.uiUrl);
    return { ok: true, url: inst.uiUrl };
  });
  registerHandler(IPC.GET_LOGS, (_event, id: unknown) =>
    dockerManager.getInstanceLogs(validateInstanceId(id)));

  registerHandler(IPC.SAVE_REMOTE, (_event, url: unknown, name?: unknown) =>
    dockerManager.saveRemoteInstance(
      requireString(url, "url"),
      typeof name === "string" ? name : undefined
    ));
  registerHandler(IPC.DELETE_REMOTE, (_event, id: unknown) =>
    dockerManager.deleteRemoteInstance(validateInstanceId(id)));

  registerHandler(IPC.SET_SETTINGS, (_event, patch: unknown) =>
    dockerManager.setSettings(validateSettingsPatch(patch)));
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
    const stateStore = new StateStore({ safeStorage });
    dockerManager = new DockerManager({ stateStore, releases: new ReleasesClient() });

    dockerManager.onEvent((event: ListenerEvent) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (event.name === "progress") {
        mainWindow.webContents.send("docker:progress", event.payload);
      } else if (event.name === "stateChanged") {
        mainWindow.webContents.send("docker:state-changed", {});
      }
    });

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

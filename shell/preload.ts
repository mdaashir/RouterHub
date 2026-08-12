import { contextBridge, ipcRenderer } from "electron";

// Safe renderer bridge. Exposes named methods only; never raw channels.

const CHANNELS = {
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
  PROGRESS: "docker:progress",
  STATE_CHANGED: "docker:state-changed",
} as const;

function invoke(channel: string): (...args: unknown[]) => Promise<unknown> {
  return (...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
}

contextBridge.exposeInMainWorld("electronAPI", {
  getAppInfo: invoke(CHANNELS.APP_INFO),
  openExternal: invoke(CHANNELS.OPEN_EXTERNAL),
  onProgress: (cb: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on(CHANNELS.PROGRESS, listener as (...args: unknown[]) => void);
    return () => {
      ipcRenderer.removeListener(CHANNELS.PROGRESS, listener as (...args: unknown[]) => void);
    };
  },
  onStateChanged: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on(CHANNELS.STATE_CHANGED, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.STATE_CHANGED, listener);
    };
  },
});

contextBridge.exposeInMainWorld("dockerManagerAPI", {
  getState: invoke(CHANNELS.GET_STATE),
  getRuntimes: invoke(CHANNELS.GET_RUNTIMES),
  startRuntime: invoke(CHANNELS.START_RUNTIME),
  setupRuntime: invoke(CHANNELS.SETUP_RUNTIME),
  pickRuntime: invoke(CHANNELS.PICK_RUNTIME),
  getReleases: invoke(CHANNELS.GET_RELEASES),
  installVersion: invoke(CHANNELS.INSTALL_VERSION),
  removeImage: invoke(CHANNELS.REMOVE_IMAGE),
  createInstance: invoke(CHANNELS.CREATE_INSTANCE),
  startInstance: invoke(CHANNELS.START_INSTANCE),
  stopInstance: invoke(CHANNELS.STOP_INSTANCE),
  restartInstance: invoke(CHANNELS.RESTART_INSTANCE),
  deleteInstance: invoke(CHANNELS.DELETE_INSTANCE),
  cloneInstance: invoke(CHANNELS.CLONE_INSTANCE),
  renameInstance: invoke(CHANNELS.RENAME_INSTANCE),
  openUI: invoke(CHANNELS.OPEN_UI),
  getInstanceLogs: invoke(CHANNELS.GET_LOGS),
  saveRemoteInstance: invoke(CHANNELS.SAVE_REMOTE),
  deleteRemoteInstance: invoke(CHANNELS.DELETE_REMOTE),
  setSettings: invoke(CHANNELS.SET_SETTINGS),
});

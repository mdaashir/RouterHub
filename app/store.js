// Renderer store — mutable state + snapshot + dm:state emission

const dockerManagerStore = {
  loading: false,
  stateLoaded: false,
  banner: { type: "", message: "" },
  dockerAvailable: false,
  instances: [],
  remoteInstances: [],
  versions: {},
  operations: [],
  settings: {},
  runtime: null,
  progress: null,
  activeTab: "instances",
};

function snapshot() {
  return {
    loading: dockerManagerStore.loading,
    stateLoaded: dockerManagerStore.stateLoaded,
    banner: { ...dockerManagerStore.banner },
    dockerAvailable: dockerManagerStore.dockerAvailable,
    instances: [...dockerManagerStore.instances],
    remoteInstances: [...dockerManagerStore.remoteInstances],
    versions: Object.fromEntries(
      Object.entries(dockerManagerStore.versions ?? {}).map(([routerId, versions]) => [
        routerId,
        Array.isArray(versions) ? [...versions] : [],
      ])
    ),
    operations: [...dockerManagerStore.operations],
    settings: { ...dockerManagerStore.settings },
    runtime: dockerManagerStore.runtime,
    progress: dockerManagerStore.progress,
    activeTab: dockerManagerStore.activeTab,
  };
}

function emitState() {
  const snap = snapshot();
  window.__dmLastState = snap;
  window.dispatchEvent(new CustomEvent("dm:state", { detail: snap }));
}

// Make store available globally
window.dockerManagerStore = dockerManagerStore;
window.__dmLastState = snapshot();

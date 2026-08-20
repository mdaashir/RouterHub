import crypto from "crypto";
import { spawn } from "child_process";
import fs from "fs";
import * as adapter from "../docker_adapter";
import { ReleasesClient } from "../releases_client";
import { ROUTERS, CUSTOM_ROUTER_ID, getRouter } from "./routers";
import { isInstallableTag, orderReleases } from "./release_tags";
import { tagsToPrune } from "./retention";
import { CODES, toErrorResponse, type ErrorResponse } from "./errors";

// Product-level router orchestration. Owns state assembly and the operations
// that mutate Docker. All Docker mechanics stay in docker_adapter.

const MANAGED_LABELS = {
  role: "router.launcher.role",
  router: "router.launcher.router",
  instance: "router.launcher.id",
} as const;

const NETWORK_NAME = "router-launcher";

function randomSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "instance";
}

// ── Types ─────────────────────────────────────────────────────────────

export interface DockerManagerState {
  routers: Record<string, { id: string; label: string; ports: Array<{ name: string; containerPort: number; defaultHostPort: number }> }>;
  versions: Record<string, Array<{ tag: string; id: string; created: number; repoDigests: string[] }>>;
  instances: InstanceInfo[];
  remoteInstances: RemoteInstance[];
  settings: Record<string, unknown>;
  operations: OperationInfo[];
}

export interface InstanceInfo {
  id: string;
  containerId: string;
  name: string;
  routerId: string;
  image: string;
  imageTag: string | null;
  status: string;
  running: boolean;
  hostPorts: Record<string, number>;
  uiUrl: string | null;
  created: number;
  labels: Record<string, string>;
}

export interface RemoteInstance {
  id: string;
  name: string;
  url: string;
  createdAt: number;
}

export interface OperationInfo {
  opId: string;
  kind: string;
  headline: string;
  phase: string;
  indeterminate: boolean;
  canCancel: boolean;
  error: ErrorResponse | null;
}

export interface ListenerEvent {
  name: "progress" | "stateChanged";
  payload?: unknown;
}

export type ListenerFn = (event: ListenerEvent) => void;

// ── DockerManager ─────────────────────────────────────────────────────

export class DockerManager {
  private stateStore: StateStoreLike;
  private logger: Console;
  private listeners = new Set<ListenerFn>();
  private operations = new Map<string, OperationInfo>();
  private opSeq = 0;
  private lastState: DockerManagerState | null = null;
  private releases: ReleasesClient;

  constructor(opts: { stateStore: StateStoreLike; logger?: Console; releases?: ReleasesClient }) {
    this.stateStore = opts.stateStore;
    this.logger = opts.logger ?? console;
    this.releases = opts.releases ?? new ReleasesClient(this.logger);
  }

  // ── Events ──────────────────────────────────────────────────────────

  onEvent(listener: ListenerFn): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(name: ListenerEvent["name"], payload?: unknown): void {
    for (const l of this.listeners) {
      try { l({ name, payload }); } catch (err) { this.logger.error("listener error", err); }
    }
  }

  // ── Operations ──────────────────────────────────────────────────────

  beginOperation(kind: string, headline: string): { opId: string; update: (patch: Partial<OperationInfo>) => void } {
    const opId = `op-${++this.opSeq}`;
    const op: OperationInfo = { opId, kind, headline, phase: "start", indeterminate: true, canCancel: false, error: null };
    this.operations.set(opId, op);
    this.emit("progress", op);
    this.emit("stateChanged");
    return { opId, update: (patch) => this.updateOperation(opId, patch) };
  }

  private updateOperation(opId: string, patch: Partial<OperationInfo>): void {
    const op = this.operations.get(opId);
    if (!op) return;
    Object.assign(op, patch);
    this.emit("progress", op);
  }

  private finishOperation(opId: string, error?: ErrorResponse): void {
    const op = this.operations.get(opId);
    if (!op) return;
    op.error = error ?? null;
    op.phase = error ? "error" : "done";
    this.emit("progress", op);
    setTimeout(() => {
      this.operations.delete(opId);
      this.emit("stateChanged");
    }, 5000);
    this.emit("stateChanged");
  }

  private async runOperation<T>(
    kind: string,
    headline: string,
    work: (update: (patch: Partial<OperationInfo>) => void) => Promise<T>
  ): Promise<T> {
    const { opId, update } = this.beginOperation(kind, headline);
    try {
      const result = await work(update);
      this.finishOperation(opId);
      return result;
    } catch (err) {
      const response = toErrorResponse(err);
      this.finishOperation(opId, response);
      throw response;
    }
  }

  // ── Runtime ─────────────────────────────────────────────────────────

  async getRuntimes(): Promise<{ endpoints: Array<{ id: string; label: string; reachable: boolean; kind: string }>; preferred: string; distinctDaemons: number }> {
    const reachable = await adapter.ping();
    return {
      endpoints: [{ id: "default", label: "Docker", reachable, kind: reachable ? "ready" : "unavailable" }],
      preferred: "default",
      distinctDaemons: reachable ? 1 : 0,
    };
  }

  async startRuntime(): Promise<{ ok: boolean; reached: boolean }> {
    const reachable = await adapter.ping();
    if (reachable) { await this.refreshState(); }
    return { ok: reachable, reached: reachable };
  }

  async setupRuntime(): Promise<{ ok: boolean; status: string; message?: string }> {
    const reachable = await adapter.ping();
    if (reachable) { await this.refreshState(); return { ok: true, status: "ready" }; }
    const dockerDesktop = this.findDockerDesktop();
    if (!dockerDesktop) {
      return { ok: false, status: "missing", message: "Docker not detected. Install Docker Desktop, then refresh." };
    }
    try {
      const child = spawn(dockerDesktop, [], { detached: true, stdio: "ignore" });
      child.unref();
      return { ok: true, status: "starting", message: "Starting Docker Desktop…" };
    } catch {
      return { ok: false, status: "error", message: "Failed to start Docker Desktop." };
    }
  }

  private findDockerDesktop(): string | null {
    if (process.platform === "win32") {
      const candidates = [
        process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Docker\\Docker\\Docker Desktop.exe`,
        process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Docker\\Docker Desktop.exe`,
      ];
      for (const c of candidates) {
        if (c && fs.existsSync(c)) return c;
      }
      return null;
    }
    if (process.platform === "darwin") {
      const p = "/Applications/Docker.app/Contents/MacOS/Docker";
      return fs.existsSync(p) ? p : null;
    }
    return null;
  }

  async pickRuntime(id: string): Promise<{ ok: boolean }> {
    if (id !== "default") throw { code: CODES.INVALID_INPUT, message: "Unknown runtime" };
    return { ok: true };
  }

  // ── State assembly ──────────────────────────────────────────────────

  async refreshState(): Promise<DockerManagerState> {
    const state: DockerManagerState = { routers: {}, versions: {}, instances: [], remoteInstances: [], settings: {}, operations: [] };

    for (const router of Object.values(ROUTERS)) {
      state.routers[router.id] = {
        id: router.id,
        label: router.label,
        ports: router.ports.map((p) => ({ name: p.name, containerPort: p.containerPort, defaultHostPort: p.defaultHostPort })),
      };
    }

    // Installed images
    const imageList = await adapter.listImages();
    const imagesByRepo = new Map<string, Array<{ tag: string; id: string; created: number; repoDigests: string[] }>>();
    for (const img of imageList) {
      for (const ref of img.repoTags) {
        let repository: string;
        let tag: string;
        try {
          // Parse image ref inline to avoid circular dependency
          const lastColon = ref.lastIndexOf(":");
          const firstSlash = ref.indexOf("/");
          repository = lastColon > -1 && (firstSlash === -1 || lastColon > firstSlash) ? ref.slice(0, lastColon) : ref;
          tag = lastColon > -1 && (firstSlash === -1 || lastColon > firstSlash) ? ref.slice(lastColon + 1) : "latest";
        } catch { continue; }
        const shortRepo = repository.replace(/^docker\.io\//, "");
        if (!imagesByRepo.has(shortRepo)) imagesByRepo.set(shortRepo, []);
        imagesByRepo.get(shortRepo)!.push({ tag, id: img.id, created: img.created, repoDigests: img.repoDigests });
      }
    }
    for (const router of Object.values(ROUTERS)) {
      state.versions[router.id] = imagesByRepo.get(router.imageRepo) ?? [];
    }

    // Managed containers
    const containers = await adapter.listContainers({ [MANAGED_LABELS.role]: "router" });
    for (const c of containers) {
      const routerId = c.Labels[MANAGED_LABELS.router] ?? CUSTOM_ROUTER_ID;
      const instanceId = c.Labels[MANAGED_LABELS.instance] ?? c.Id.slice(0, 12);
      const router = getRouter(routerId);
      const inspect = await adapter.inspectContainer(c.Id);
      const hostPorts: Record<string, number> = {};
      if (inspect && router) {
        for (const p of router.ports) {
          const hp = adapter.publishedPort(inspect, p.containerPort);
          if (hp) hostPorts[p.name] = hp;
        }
      }
      const uiUrl = router && hostPorts["dashboard"] ? `http://localhost:${hostPorts["dashboard"]}` : null;
      const imageTag = c.Image.includes(":") ? c.Image.split(":").slice(-1)[0]! : null;
      state.instances.push({
        id: instanceId,
        containerId: c.Id,
        name: c.Names[0]?.replace(/^\//, "") ?? instanceId,
        routerId,
        image: c.Image,
        imageTag,
        status: c.State,
        running: c.State === "running",
        hostPorts,
        uiUrl,
        created: c.Created,
        labels: c.Labels,
      });
    }

    state.remoteInstances = (this.stateStore.get("remoteInstances") as RemoteInstance[]) ?? [];
    state.settings = (this.stateStore.get("settings") as Record<string, unknown>) ?? {};
    state.operations = [...this.operations.values()];

    this.lastState = state;
    this.emit("stateChanged");
    return state;
  }

  async getState(): Promise<DockerManagerState> {
    if (this.lastState) return this.lastState;
    return this.refreshState();
  }

  // ── Port allocation ─────────────────────────────────────────────────

  async allocateHostPorts(routerId: string, requested?: Record<string, number>): Promise<Record<string, number>> {
    const router = getRouter(routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Unknown router" };
    const used = new Set<number>();
    const containers = await adapter.listContainers({ [MANAGED_LABELS.role]: "router" });
    for (const c of containers) {
      const inspect = await adapter.inspectContainer(c.Id);
      if (!inspect) continue;
      for (const hp of adapter.publishedPorts(inspect)) used.add(hp);
    }
    const alloc: Record<string, number> = {};
    for (const p of router.ports) {
      let wanted = requested?.[p.name] ?? p.defaultHostPort;
      if (!Number.isInteger(wanted) || wanted < 1024 || wanted > 65535) {
        throw { code: CODES.INVALID_INPUT, message: `Invalid host port for ${p.name}` };
      }
      while (used.has(wanted)) wanted += 1;
      if (wanted > 65535) {
        throw { code: CODES.INVALID_INPUT, message: `No available host port for ${p.name}` };
      }
      used.add(wanted);
      alloc[p.name] = wanted;
    }
    return alloc;
  }

  // ── Releases ────────────────────────────────────────────────────────

  async getReleases(routerId: string): Promise<{ releases: unknown[]; tags: string[] }> {
    const router = getRouter(routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Unknown router" };
    const releases = await this.releasesClient().listReleases(router.releaseRepo);
    const tags = orderReleases(releases.map((r) => r.tag));
    return { releases, tags };
  }

  private releasesClient(): ReleasesClient {
    return this.releases;
  }

  // ── Install ─────────────────────────────────────────────────────────

  async installVersion(routerId: string, tag: string): Promise<{ opId: string }> {
    const router = getRouter(routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Unknown router" };
    if (!isInstallableTag(tag)) throw { code: CODES.INVALID_IMAGE, message: "Unsafe tag" };
    const imageRef = `${router.imageRepo}:${tag}`;
    const { opId } = this.beginOperation("install", `Installing ${router.label} ${tag}`);
    try {
      await adapter.pullImage(imageRef, () => this.updateOperation(opId, { phase: "pull", indeterminate: true }));
      await this.pruneImages(routerId);
      await this.refreshState();
      this.finishOperation(opId);
      return { opId };
    } catch (err) {
      const response = toErrorResponse(err);
      this.finishOperation(opId, response);
      throw response;
    }
  }

  private async pruneImages(routerId: string): Promise<void> {
    const router = getRouter(routerId);
    if (!router) return;
    const configured = this.stateStore.get("settings");
    const retentionCount = configured && typeof configured === "object"
      ? (configured as Record<string, unknown>).retentionCount
      : undefined;
    const count = typeof retentionCount === "number" && Number.isInteger(retentionCount) && retentionCount >= 0
      ? retentionCount
      : 2;
    const images = await adapter.listImages(router.imageRepo);
    const tags = images.flatMap((image) =>
      image.repoTags
        .filter((ref) => ref.startsWith(`${router.imageRepo}:`))
        .map((ref) => ref.slice(router.imageRepo.length + 1))
    );
    const protectedTags = new Set(
      (this.lastState?.instances ?? [])
        .filter((instance) => instance.routerId === routerId && instance.imageTag)
        .map((instance) => instance.imageTag as string)
    );
    const pruneTags = tagsToPrune(tags.map((releaseTag) => ({ releaseTag })), count);
    for (const image of images) {
      const imageTags = image.repoTags
        .filter((ref) => ref.startsWith(`${router.imageRepo}:`))
        .map((ref) => ref.slice(router.imageRepo.length + 1));
      if (imageTags.some((tag) => pruneTags.includes(tag)) && !imageTags.some((tag) => protectedTags.has(tag))) {
        await adapter.removeImage(image.id);
      }
    }
  }

  async removeImage(routerId: string, tag: string): Promise<{ ok: true }> {
    const router = getRouter(routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Unknown router" };
    if (!isInstallableTag(tag)) throw { code: CODES.INVALID_IMAGE, message: "Unsafe tag" };
    const images = await adapter.listImages(router.imageRepo);
    const target = images.find((img) => img.repoTags.includes(`${router.imageRepo}:${tag}`));
    if (!target) throw { code: CODES.DOCKER_NOT_FOUND, message: "Image not installed" };
    try {
      await adapter.removeImage(target.id);
      await this.refreshState();
      return { ok: true };
    } catch (err) {
      throw toErrorResponse(err);
    }
  }

  // ── Instances ───────────────────────────────────────────────────────

  async createInstance(routerId: string, opts: { name?: string; tag?: string; ports?: Record<string, number> } = {}): Promise<{ opId: string; instanceId: string; containerId: string; hostPorts: Record<string, number> }> {
    const router = getRouter(routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Unknown router" };
    const name = opts.name ?? `${router.id}-instance-${Date.now().toString(36)}`;
    if (typeof name !== "string" || name.trim().length === 0 || name.length > 80) {
      throw { code: CODES.INVALID_INPUT, message: "Instance name must be 1-80 characters" };
    }
    const tag = opts.tag ?? router.defaultTag;
    if (!isInstallableTag(tag)) throw { code: CODES.INVALID_IMAGE, message: "Unsafe tag" };

    const instanceId = crypto.randomUUID();
    const containerName = `${slugify(name)}-${instanceId.slice(0, 8)}`;
    const labels: Record<string, string> = {
      [MANAGED_LABELS.role]: "router",
      [MANAGED_LABELS.router]: routerId,
      [MANAGED_LABELS.instance]: instanceId,
    };
    const hostPorts = await this.allocateHostPorts(routerId, opts.ports);
    const env: Record<string, string> = { ...router.defaultEnv };
    for (const key of router.generatedEnvKeys) {
      if (!env[key]) env[key] = randomSecret();
    }

    const needsRedis = Boolean(router.needsRedis && router.redisImage);
    if (needsRedis) {
      await adapter.createNetwork(NETWORK_NAME).catch(() => {});
      const redisName = "omniroute-redis";
      const redis = await adapter.inspectContainer(redisName);
      if (!redis) {
        await adapter.createContainer({
          name: redisName,
          image: router.redisImage!,
          labels: { [MANAGED_LABELS.role]: "redis" },
          volumes: [{ name: "omniroute-redis-data", containerPath: "/data" }],
        });
        await adapter.connectToNetwork(redisName, NETWORK_NAME);
        await adapter.startContainer(redisName);
      } else {
        await adapter.connectToNetwork(redis.Id, NETWORK_NAME);
        if (redis.State?.Running !== true) await adapter.startContainer(redisName);
      }
    }

    await adapter.createNetwork(NETWORK_NAME).catch(() => {});

    const { opId } = this.beginOperation("create", `Creating ${router.label} instance`);
    let containerId: string | null = null;
    try {
      this.updateOperation(opId, { phase: "pull", indeterminate: true });
      await adapter.pullImage(`${router.imageRepo}:${tag}`);
      this.updateOperation(opId, { phase: "create" });
      const volumes = router.volumes.map((v) => ({ name: `${instanceId}-${v.name}`, containerPath: v.containerPath }));
      const ports = router.ports.map((p) => ({ containerPort: p.containerPort, hostPort: hostPorts[p.name]! }));
      containerId = await adapter.createContainer({ name: containerName, image: `${router.imageRepo}:${tag}`, env, labels, ports, volumes });
      if (router.needsRedis) {
        await adapter.connectToNetwork(containerId, NETWORK_NAME);
      }
      this.updateOperation(opId, { phase: "start" });
      await adapter.startContainer(containerId);
      await this.refreshState();
      this.finishOperation(opId);
      return { opId, instanceId, containerId, hostPorts };
    } catch (err) {
      if (containerId) {
        await adapter.removeContainer(containerId, true).catch((rollbackErr) =>
          this.logger.error("create rollback failed", rollbackErr)
        );
      }
      const response = toErrorResponse(err);
      this.finishOperation(opId, response);
      throw response;
    }
  }

  async startInstance(id: string): Promise<{ ok: true }> {
    const inst = await this.findInstance(id);
    return this.runOperation("start", `Starting ${inst.name}`, async (update) => {
      update({ phase: "start" });
      await adapter.startContainer(inst.containerId);
      await this.refreshState();
      return { ok: true };
    });
  }

  async stopInstance(id: string): Promise<{ ok: true }> {
    const inst = await this.findInstance(id);
    return this.runOperation("stop", `Stopping ${inst.name}`, async (update) => {
      update({ phase: "stop" });
      await adapter.stopContainer(inst.containerId);
      await this.refreshState();
      return { ok: true };
    });
  }

  async restartInstance(id: string): Promise<{ ok: true }> {
    const inst = await this.findInstance(id);
    return this.runOperation("restart", `Restarting ${inst.name}`, async (update) => {
      update({ phase: "restart" });
      await adapter.restartContainer(inst.containerId);
      await this.refreshState();
      return { ok: true };
    });
  }

  async deleteInstance(id: string, deleteStorage = false): Promise<{ opId: string }> {
    const inst = await this.findInstance(id);
    const router = getRouter(inst.routerId);
    const storageNames = router ? router.volumes.map((v) => `${inst.id}-${v.name}`) : [];
    const { opId } = this.beginOperation("delete", `Deleting ${inst.name}`);
    try {
      this.updateOperation(opId, { phase: "stop" });
      await adapter.stopContainer(inst.containerId).catch(() => {});
      this.updateOperation(opId, { phase: "remove" });
      await adapter.removeContainer(inst.containerId, false);
      if (deleteStorage) {
        for (const v of storageNames) {
          await adapter.removeVolume(v).catch(() => {});
        }
      }
      await this.refreshState();
      this.finishOperation(opId);
      return { opId };
    } catch (err) {
      const response = toErrorResponse(err);
      this.finishOperation(opId, response);
      throw response;
    }
  }

  async cloneInstance(id: string): Promise<{ opId: string; instanceId: string; containerId: string; hostPorts: Record<string, number> }> {
    const src = await this.findInstance(id);
    const router = getRouter(src.routerId);
    if (!router) throw { code: CODES.INVALID_INPUT, message: "Cannot clone custom instances" };
    const tag = src.imageTag ?? router.defaultTag;
    return this.createInstance(src.routerId, { name: `${src.name}-clone`, tag });
  }

  async renameInstance(id: string, name: string): Promise<{ ok: true }> {
    if (typeof name !== "string" || name.trim().length === 0 || name.length > 80) {
      throw { code: CODES.INVALID_INPUT, message: "Instance name must be 1-80 characters" };
    }
    const inst = await this.findInstance(id);
    return this.runOperation("rename", `Renaming ${inst.name}`, async (update) => {
      update({ phase: "rename" });
      await adapter.renameContainer(inst.containerId, name.trim());
      await this.refreshState();
      return { ok: true };
    });
  }

  async findInstance(id: string): Promise<InstanceInfo> {
    const state = await this.refreshState();
    const inst = state.instances.find((i) => i.id === id || i.containerId === id);
    if (!inst) throw { code: CODES.INSTANCE_NOT_FOUND, message: "Instance not found" };
    return inst;
  }

  async getInstanceLogs(id: string): Promise<string> {
    const inst = await this.findInstance(id);
    return adapter.getLogs(inst.containerId, 500);
  }

  // ── Remote instances ────────────────────────────────────────────────

  async saveRemoteInstance(url: string, name?: string): Promise<{ ok: true }> {
    let normalized: string;
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("bad protocol");
      normalized = u.origin;
    } catch {
      throw { code: CODES.INVALID_URL, message: "Enter a valid http(s) URL" };
    }
    const remoteInstances = (this.stateStore.get("remoteInstances") as RemoteInstance[]) ?? [];
    const existing = remoteInstances.find((r) => r.url === normalized);
    if (existing) {
      existing.name = name ?? existing.name;
    } else {
      remoteInstances.push({ id: crypto.randomUUID(), name: name ?? normalized, url: normalized, createdAt: Date.now() });
    }
    this.stateStore.set("remoteInstances", remoteInstances);
    await this.refreshState();
    return { ok: true };
  }

  async deleteRemoteInstance(id: string): Promise<{ ok: true }> {
    const remoteInstances = ((this.stateStore.get("remoteInstances") as RemoteInstance[]) ?? []).filter((r) => r.id !== id);
    this.stateStore.set("remoteInstances", remoteInstances);
    await this.refreshState();
    return { ok: true };
  }

  // ── Settings ────────────────────────────────────────────────────────

  async setSettings(patch: Record<string, unknown>): Promise<{ ok: true }> {
    const settings = { ...(this.stateStore.get("settings") as Record<string, unknown> ?? {}), ...patch };
    this.stateStore.set("settings", settings);
    await this.refreshState();
    return { ok: true };
  }
}

// ── State store interface (injected, not implemented here) ────────────

export interface StateStoreLike {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

export { MANAGED_LABELS };

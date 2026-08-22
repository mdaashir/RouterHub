import Docker from "dockerode";
import { parseImageReference } from "./registry";

// Generic Docker abstraction. Product semantics live in docker_manager.

let dockerClient: Docker | null = null;

export function getDocker(): Docker {
  if (!dockerClient) {
    dockerClient = new Docker();
  }
  return dockerClient;
}

export async function ping(): Promise<boolean> {
  try {
    await getDocker().ping();
    return true;
  } catch {
    return false;
  }
}

export interface PullProgress {
  phase: "pull";
  message: string;
}

export async function pullImage(
  imageRef: string,
  onProgress?: (e: PullProgress) => void
): Promise<string> {
  const { reference } = parseImageReference(imageRef);
  const docker = getDocker();
  const stream = await docker.pull(reference);
  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(
      stream,
      (err: Error | null) => (err ? reject(err) : resolve()),
      (event: { status?: string }) => {
        if (event?.status && onProgress) {
          onProgress({ phase: "pull", message: event.status });
        }
      }
    );
  });
  return reference;
}

export interface DockerImage {
  id: string;
  repoDigests: string[];
  repoTags: string[];
  created: number;
}

export async function listImages(repository?: string): Promise<DockerImage[]> {
  const docker = getDocker();
  const opts = repository
    ? { filters: { reference: [`${repository}:*`] } }
    : {};
  const images = await docker.listImages(opts);
  return images.map((img) => ({
    id: img.Id,
    repoDigests: img.RepoDigests ?? [],
    repoTags: img.RepoTags ?? [],
    created: img.Created,
  }));
}

export async function inspectImage(imageId: string): Promise<unknown | null> {
  try {
    return await getDocker().getImage(imageId).inspect();
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode === 404) return null;
    throw err;
  }
}

export async function removeImage(imageId: string): Promise<void> {
  await getDocker().getImage(imageId).remove();
}

export interface PortMapping {
  containerPort: number;
  hostPort: number;
}

export interface VolumeMount {
  name: string;
  containerPath: string;
}

export interface CreateContainerOpts {
  name: string;
  image: string;
  env?: Record<string, string>;
  labels?: Record<string, string>;
  ports?: PortMapping[];
  volumes?: VolumeMount[];
}

export async function createContainer(
  opts: CreateContainerOpts
): Promise<string> {
  const docker = getDocker();
  const Env = Object.entries(opts.env ?? {}).map(([k, v]) => `${k}=${v}`);
  const ExposedPorts: Record<string, object> = {};
  const PortBindings: Record<string, Array<{ HostPort: string }>> = {};
  for (const p of opts.ports ?? []) {
    const key = `${p.containerPort}/tcp`;
    ExposedPorts[key] = {};
    PortBindings[key] = [{ HostPort: String(p.hostPort) }];
  }
  const Mounts = (opts.volumes ?? []).map((v) => ({
    Type: "volume" as const,
    Source: v.name,
    Target: v.containerPath,
  }));
  const container = await docker.createContainer({
    name: opts.name,
    Image: opts.image,
    Env,
    Labels: opts.labels,
    ExposedPorts,
    HostConfig: {
      PortBindings,
      Mounts,
      RestartPolicy: { Name: "unless-stopped" },
    },
  });
  return container.id;
}

export async function startContainer(id: string): Promise<void> {
  await getDocker().getContainer(id).start();
}

export async function stopContainer(id: string): Promise<void> {
  try {
    await getDocker().getContainer(id).stop({ t: 10 });
  } catch (err: unknown) {
    const e = err as { statusCode?: number };
    if (e.statusCode === 304 || e.statusCode === 404) return;
    throw err;
  }
}

export async function restartContainer(id: string): Promise<void> {
  try {
    await getDocker().getContainer(id).restart({ t: 10 });
  } catch (err: unknown) {
    const e = err as { statusCode?: number };
    if (e.statusCode === 404) return;
    throw err;
  }
}

export async function removeContainer(
  id: string,
  force = false
): Promise<void> {
  try {
    await getDocker().getContainer(id).remove({ force, v: false });
  } catch (err: unknown) {
    const e = err as { statusCode?: number };
    if (e.statusCode === 404) return;
    throw err;
  }
}

export async function inspectContainer(
  id: string
): Promise<Docker.ContainerInspectInfo | null> {
  try {
    return await getDocker().getContainer(id).inspect();
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode === 404) return null;
    throw err;
  }
}

export async function renameContainer(
  id: string,
  name: string
): Promise<void> {
  try {
    await getDocker().getContainer(id).rename({ name });
  } catch (err: unknown) {
    const e = err as { statusCode?: number };
    if (e.statusCode === 404) return;
    throw err;
  }
}

export interface ContainerListEntry {
  Id: string;
  Names: string[];
  Image: string;
  State: string;
  Status: string;
  Created: number;
  Labels: Record<string, string>;
  Ports: Array<{
    PrivatePort: number;
    PublicPort?: number;
    Type: string;
  }>;
}

export async function listContainers(
  labels?: Record<string, string>
): Promise<ContainerListEntry[]> {
  const filterParts = labels
    ? Object.entries(labels).map(([k, v]) => `${k}=${v}`)
    : [];
  const filters: Record<string, string[]> | undefined = filterParts.length
    ? { label: filterParts }
    : undefined;
  return getDocker().listContainers({ all: true, filters }) as unknown as Promise<
    ContainerListEntry[]
  >;
}

export async function getLogs(
  id: string,
  tail = 500
): Promise<string> {
  const container = getDocker().getContainer(id);
  const stream = (await container.logs({
    stdout: true,
    stderr: true,
    tail,
    timestamps: false,
  })) as unknown as NodeJS.ReadableStream;
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (d: Buffer) => chunks.push(d));
    stream.on("end", () => {
      const buf = Buffer.concat(chunks);
      let out = "";
      let offset = 0;
      let framed = true;
      while (offset + 8 <= buf.length) {
        const streamType = buf[offset];
        const size = buf.readUInt32BE(offset + 4);
        if ((streamType !== 1 && streamType !== 2) || offset + 8 + size > buf.length) {
          framed = false;
          break;
        }
        out += buf.slice(offset + 8, offset + 8 + size).toString("utf8");
        offset += 8 + size;
      }
      resolve(framed && offset === buf.length ? out : buf.toString("utf8"));
    });
    stream.on("error", reject);
  });
}

export function publishedPorts(
  inspect: Docker.ContainerInspectInfo
): number[] {
  const bindings = inspect.NetworkSettings?.Ports;
  if (!bindings) return [];
  return Object.values(bindings).flatMap((entries) =>
    Array.isArray(entries)
      ? entries.flatMap((entry) => {
          const port = Number(entry?.HostPort);
          return Number.isInteger(port) && port > 0 ? [port] : [];
        })
      : []
  );
}

export function publishedPort(
  inspect: Docker.ContainerInspectInfo,
  containerPort: number
): number | null {
  const bindings = inspect.NetworkSettings?.Ports;
  const entry = bindings?.[`${containerPort}/tcp` as keyof typeof bindings];
  if (Array.isArray(entry) && entry[0]?.HostPort) {
    return Number(entry[0].HostPort);
  }
  return null;
}

export async function createVolume(name: string): Promise<void> {
  await getDocker().createVolume({ Name: name });
}

export async function removeVolume(name: string): Promise<void> {
  await getDocker().getVolume(name).remove();
}

export async function createNetwork(
  name: string
): Promise<Docker.Network> {
  try {
    return await getDocker().createNetwork({
      Name: name,
      CheckDuplicate: true,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("already exists")) {
      return getDocker().getNetwork(name);
    }
    throw err;
  }
}

export async function connectToNetwork(
  containerId: string,
  networkName: string
): Promise<void> {
  try {
    const network = getDocker().getNetwork(networkName);
    await network.connect({ Container: containerId });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("already exists")) return;
    throw err;
  }
}

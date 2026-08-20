import fs from "fs";
import path from "path";

// Persisted launcher state under Electron userData. Plain JSON for
// non-sensitive data; credentials go through safeStorage (DPAPI on Windows).

function resolveUserDataPath(): string {
  if (process.env.ROUTER_LAUNCHER_USER_DATA) {
    return process.env.ROUTER_LAUNCHER_USER_DATA;
  }
  if (process.platform === "win32") {
    const base = process.env.APPDATA;
    if (base) return path.join(base, "router-launcher");
  } else if (process.platform === "darwin") {
    const home = process.env.HOME;
    if (home) return path.join(home, "Library", "Application Support", "router-launcher");
  }
  const home = process.env.HOME ?? process.env.USERPROFILE;
  if (home) return path.join(home, ".router-launcher");
  return path.join(process.cwd(), ".router-launcher");
}

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(buffer: Buffer): string;
}

export class StateStore {
  private dir: string;
  private file: string;
  private data: Record<string, unknown>;
  private safeStorage: SafeStorageLike | null;
  private logger: Console;

  constructor(opts?: { userDataPath?: string; safeStorage?: SafeStorageLike; logger?: Console }) {
    this.dir = opts?.userDataPath ?? resolveUserDataPath();
    this.file = path.join(this.dir, "state.json");
    this.data = {};
    this.safeStorage = opts?.safeStorage ?? null;
    this.logger = opts?.logger ?? console;
    this.load();
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(this.file, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("State must be a JSON object");
      }
      this.data = parsed as Record<string, unknown>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        this.data = {};
        return;
      }
      this.logger.error("state load failed", err);
      try {
        fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      } catch (backupErr) {
        this.logger.error("state backup failed", backupErr);
      }
      this.data = {};
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = this.file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      this.logger.error("state save failed", err);
    }
  }

  get(key: string): unknown {
    return this.data[key];
  }

  set(key: string, value: unknown): void {
    this.data[key] = value;
    this.save();
  }

  isEncryptionAvailable(): boolean {
    return Boolean(this.safeStorage?.isEncryptionAvailable());
  }

  setCredential(key: string, value: string): void {
    if (!this.isEncryptionAvailable()) throw new Error("Secure storage unavailable");
    const enc = this.safeStorage!.encryptString(value);
    this.set(`cred:${key}`, enc.toString("base64"));
  }

  getCredential(key: string): string | null {
    const enc = this.data[`cred:${key}`] as string | undefined;
    if (!enc) return null;
    if (!this.isEncryptionAvailable()) return null;
    return this.safeStorage!.decryptString(Buffer.from(enc, "base64"));
  }

  hasCredential(key: string): boolean {
    return Boolean(this.data[`cred:${key}`]);
  }

  clearCredential(key: string): void {
    delete this.data[`cred:${key}`];
    this.save();
  }
}

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { StateStore, type SafeStorageLike } from "./state_store";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "router-launcher-test-"));
}

const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, "utf8"),
  decryptString: (value) => value.toString("utf8"),
};

test("persists ordinary state across instances", () => {
  const dir = tempDir();
  new StateStore({ userDataPath: dir }).set("settings", { retentionCount: 3 });
  assert.deepEqual(new StateStore({ userDataPath: dir }).get("settings"), { retentionCount: 3 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("stores and explicitly clears encrypted credentials", () => {
  const dir = tempDir();
  const store = new StateStore({ userDataPath: dir, safeStorage });
  store.setCredential("token", "secret");
  assert.equal(store.getCredential("token"), "secret");
  store.clearCredential("token");
  assert.equal(store.hasCredential("token"), false);
  assert.equal(store.getCredential("token"), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

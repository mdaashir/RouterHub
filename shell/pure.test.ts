import assert from "node:assert/strict";
import test from "node:test";
import { parseImageReference, isSafeTag, sortTags } from "./docker_adapter/registry";
import { tagsToPrune } from "./docker_manager/retention";
import { StateStore } from "./state_store";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("parseImageReference handles registry ports and tags", () => {
  assert.deepEqual(parseImageReference("registry.example:5000/router:v1.2.3"), {
    repository: "registry.example:5000/router",
    tag: "v1.2.3",
    reference: "registry.example:5000/router:v1.2.3",
  });
});

test("image tags accept channels and semver but reject unsafe input", () => {
  assert.equal(isSafeTag("latest"), true);
  assert.equal(isSafeTag("v1.2.3"), true);
  assert.equal(isSafeTag("latest;rm"), false);
  assert.equal(isSafeTag(""), false);
});

test("sortTags orders semver releases before channel tags", () => {
  assert.deepEqual(sortTags(["latest", "v1.0.0", "v2.0.0", "ready"]), [
    "v2.0.0",
    "v1.0.0",
    "latest",
    "ready",
  ]);
});

test("tagsToPrune preserves channels and keeps newest releases", () => {
  assert.deepEqual(
    tagsToPrune(
      [
        { releaseTag: "latest" },
        { releaseTag: "v1.0.0" },
        { releaseTag: "v3.0.0" },
        { releaseTag: "v2.0.0" },
      ],
      2
    ),
    ["v1.0.0"]
  );
});

test("tagsToPrune rejects invalid retention counts", () => {
  assert.throws(() => tagsToPrune([{ releaseTag: "v1.0.0" }], -1), /non-negative integer/);
  assert.throws(() => tagsToPrune([{ releaseTag: "v1.0.0" }], 1.5), /non-negative integer/);
});

test("StateStore preserves corrupt state for recovery", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "router-launcher-test-"));
  const file = path.join(dir, "state.json");
  fs.writeFileSync(file, "not-json");
  const store = new StateStore({ userDataPath: dir, logger: { error() {} } as Console });
  assert.equal(store.get("missing"), undefined);
  assert.equal(fs.readdirSync(dir).some((name) => name.startsWith("state.json.corrupt-")), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

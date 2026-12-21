import assert from "node:assert/strict";
import test from "node:test";
import { isInstallableTag, orderReleases } from "./release_tags";

test("orders semantic releases before channel tags", () => {
  assert.deepEqual(orderReleases(["latest", "v1.2.0", "1.10.0", "testing", "v1.3.0"]), [
    "1.10.0",
    "v1.3.0",
    "v1.2.0",
    "latest",
    "testing",
  ]);
});

test("accepts safe channel and semantic tags", () => {
  assert.equal(isInstallableTag("latest"), true);
  assert.equal(isInstallableTag("v1.2.3"), true);
  assert.equal(isInstallableTag("1.2.3-beta.1"), true);
});

test("rejects unsafe image tags", () => {
  assert.equal(isInstallableTag("latest; rm -rf /"), false);
  assert.equal(isInstallableTag(""), false);
});

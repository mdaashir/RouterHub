import assert from "node:assert/strict";
import test from "node:test";
import { tagsToPrune } from "./retention";

test("retains newest semantic releases and ignores channel tags", () => {
  assert.deepEqual(
    tagsToPrune(
      [{ releaseTag: "latest" }, { releaseTag: "v1.0.0" }, { releaseTag: "v1.2.0" }, { releaseTag: "v1.1.0" }],
      2
    ),
    ["v1.0.0"]
  );
});

test("rejects invalid retention counts", () => {
  assert.throws(() => tagsToPrune([], -1), /non-negative integer/);
  assert.throws(() => tagsToPrune([], 1.5), /non-negative integer/);
});

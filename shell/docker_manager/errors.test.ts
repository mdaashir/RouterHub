import assert from "node:assert/strict";
import test from "node:test";
import { CODES, toErrorResponse } from "./errors";

test("preserves structured application errors", () => {
  assert.deepEqual(toErrorResponse({ code: CODES.INVALID_URL, message: "Bad URL" }), {
    code: CODES.INVALID_URL,
    message: "Bad URL",
  });
});

test("maps Docker connectivity failures", () => {
  assert.equal(toErrorResponse(new Error("connect ECONNREFUSED 127.0.0.1:2375")).code, CODES.DOCKER_UNAVAILABLE);
});

test("maps Docker not-found and conflict failures", () => {
  assert.equal(toErrorResponse({ statusCode: 404, message: "missing" }).code, CODES.DOCKER_NOT_FOUND);
  assert.equal(toErrorResponse({ statusCode: 409, message: "in use" }).code, CODES.DOCKER_IMAGE_IN_USE);
});

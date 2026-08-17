import assert from "node:assert/strict";
import test from "node:test";
import { dataSchema } from "./admin-tools.js";

test("admin data parses a JSON-encoded string body", () => {
  assert.deepEqual(dataSchema.parse('{"applied_tags":["1","2"]}'), {
    applied_tags: ["1", "2"],
  });
});

test("admin data passes objects through untouched", () => {
  assert.deepEqual(dataSchema.parse({ name: "build-demo", type: 0 }), {
    name: "build-demo",
    type: 0,
  });
});

test("admin data leaves a non-JSON string as-is", () => {
  assert.equal(dataSchema.parse("not json"), "not json");
});

test("admin data stays optional", () => {
  assert.equal(dataSchema.parse(undefined), undefined);
});

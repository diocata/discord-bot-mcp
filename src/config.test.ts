import assert from "node:assert/strict";
import test from "node:test";
import { parseBoolean, parseChannelIds } from "./config.js";

test("parseBoolean enables only explicit true values", () => {
  assert.equal(parseBoolean("true"), true);
  assert.equal(parseBoolean("TRUE"), true);
  assert.equal(parseBoolean("1"), true);
  assert.equal(parseBoolean("yes"), false);
  assert.equal(parseBoolean(undefined), false);
});

test("parseChannelIds trims, filters, and deduplicates values", () => {
  assert.deepEqual(
    [...parseChannelIds(" 123,456,,123 ")],
    ["123", "456"],
  );
});

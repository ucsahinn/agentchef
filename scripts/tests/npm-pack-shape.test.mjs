import assert from "node:assert/strict";
import test from "node:test";
import { normalizePackOutput } from "../lib/npm-pack.mjs";

test("npm 11 array output and npm 12 object output normalize to the same list", () => {
  const entry = { id: "p@1.0.0", files: [{ path: "a.md" }] };
  assert.deepEqual(normalizePackOutput([entry]), [entry]);
  assert.deepEqual(normalizePackOutput({ p: entry }), [entry]);
  assert.deepEqual(normalizePackOutput({ a: entry, b: entry }), [entry, entry]);
});

test("anything else normalizes to an empty list", () => {
  assert.deepEqual(normalizePackOutput(null), []);
  assert.deepEqual(normalizePackOutput("x"), []);
  assert.deepEqual(normalizePackOutput({ error: "x" }), []);
});

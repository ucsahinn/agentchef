import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { LIVE_STATUS_LADDER, liveStatus } from "../lib/doctor-live-status.mjs";
import { OBSERVABILITY_SIGNALS, inspectObservability } from "../lib/doctor-observability.mjs";

const now = Date.parse("2026-12-15T12:00:00Z");
const day = 24 * 3600 * 1000;

test("the ladder walks configured -> authenticated -> verified -> stale -> missing", () => {
  assert.deepEqual(LIVE_STATUS_LADDER, ["configured", "authenticated", "verified", "stale", "missing"]);
  assert.equal(liveStatus({ configured: false }, now).state, "missing");
  assert.equal(liveStatus({ configured: true }, now).state, "configured");
  assert.equal(liveStatus({ configured: true, authenticated: true }, now).state, "authenticated");
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: now - day }, now).state, "verified");
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: now - 30 * day }, now).state, "stale");
});

test("being in config never counts as working; each state names the next move", () => {
  assert.equal(liveStatus({ configured: true }, now).verdict, "next-fix");
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: now - day }, now).verdict, "keep");
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: now - 30 * day }, now).verdict, "next-fix");
  assert.equal(liveStatus({ configured: false }, now).verdict, "cut");
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: now - day, duplicateOf: "other" }, now).verdict, "merge");
});

test("an unparseable verification time is stale, not verified", () => {
  assert.equal(liveStatus({ configured: true, authenticated: true, verifiedAt: "garbage" }, now).state, "stale");
});

test("observability readiness reports each missing signal source", () => {
  const files = new Set(OBSERVABILITY_SIGNALS.map((s) => s.file));
  const scripts = Object.fromEntries(OBSERVABILITY_SIGNALS.map((s) => [s.npmScript, "x"]));
  assert.deepEqual(inspectObservability({ exists: (f) => files.has(f), packageScripts: scripts }).failures, []);
  const broken = inspectObservability({ exists: () => false, packageScripts: {} });
  assert.equal(broken.failures.length, OBSERVABILITY_SIGNALS.length * 2);
  assert.equal(broken.ready, 0);
});

test("the shipped repo is observability-ready", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const result = inspectObservability({ exists: (f) => fs.existsSync(new URL(`../../${f}`, import.meta.url)), packageScripts: pkg.scripts });
  assert.deepEqual(result.failures, []);
});

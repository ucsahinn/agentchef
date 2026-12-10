import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildRepoMap, extractSymbols } from "../repo-map.mjs";

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "repo-map-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "src", "a.ts"), "export function alpha() {}\nexport class Beta {}\nexport const gamma = 1;\n");
  fs.writeFileSync(path.join(dir, "b.py"), "def delta():\n  pass\nclass Eps:\n  pass\n");
  fs.writeFileSync(path.join(dir, "c.ps1"), "function Get-Zeta {}\n");
  fs.writeFileSync(path.join(dir, "d.gd"), "class_name Eta\nfunc _ready():\n  pass\n");
  fs.writeFileSync(path.join(dir, "node_modules", "x.js"), "export function ignored() {}\n");
  return dir;
}

test("extractSymbols finds names per language", () => {
  assert.deepEqual(extractSymbols("export async function a() {}\nclass B {}", ".mjs"), ["a", "B"]);
  assert.deepEqual(extractSymbols("function Get-X {}", ".ps1"), ["Get-X"]);
  assert.deepEqual(extractSymbols("x", ".txt"), []);
});

test("repo map ranks by symbol count and skips node_modules", () => {
  const dir = fixture();
  try {
    const map = buildRepoMap(dir, 1000);
    assert.ok(map.startsWith("src/a.ts"), "file with most symbols first");
    for (const name of ["alpha", "Beta", "delta", "Get-Zeta", "Eta", "_ready"]) assert.ok(map.includes(name), name);
    assert.ok(!map.includes("ignored"));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("repo map honors the token budget", () => {
  const dir = fixture();
  try {
    const map = buildRepoMap(dir, 20);
    assert.ok(map.length <= 20 * 4, `length ${map.length}`);
    assert.match(map, /omitted by budget|a\.ts/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

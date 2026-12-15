import assert from "node:assert/strict";
import * as childProcess from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { checkPackageClosure, collectRelativeSpecifiers, isShipped } from "../lib/package-closure.mjs";

const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

test("collectRelativeSpecifiers finds static, re-export, dynamic, and require forms", () => {
  const text = [
    'import a from "./a.mjs";',
    'import { b } from "../b.mjs";',
    'import "./side.mjs";',
    'export * from "./c.mjs";',
    'const d = await import("./d.mjs");',
    'const e = require("./e.cjs");',
    'import fs from "node:fs";',
    'import x from "pkg";'
  ].join("\n");
  assert.deepEqual(collectRelativeSpecifiers(text).sort(), ["../b.mjs", "./a.mjs", "./c.mjs", "./d.mjs", "./e.cjs", "./side.mjs"]);
});

test("isShipped honors package files entries and negations", () => {
  const files = ["scripts/", "docs/", "!docs/agent-results/**", "README.md"];
  assert.equal(isShipped("scripts/a.mjs", files), true);
  assert.equal(isShipped("README.md", files), true);
  assert.equal(isShipped("docs/x.md", files), true);
  assert.equal(isShipped("docs/agent-results/x.md", files), false);
  assert.equal(isShipped("tmp/x.mjs", files), false);
});

test("a relative import that does not resolve, or resolves outside the package, is a finding", () => {
  const present = new Map([
    ["scripts/a.mjs", 'import "./b.mjs"; import "./missing.mjs"; import "../tmp/out.mjs"; import "./dir/index.mjs";'],
    ["scripts/b.mjs", ""],
    ["scripts/dir/index.mjs", ""],
    ["tmp/out.mjs", ""]
  ]);
  const result = checkPackageClosure({
    files: [...present.keys()],
    packageFiles: ["scripts/"],
    exists: (rel) => present.has(rel),
    read: (rel) => present.get(rel)
  });
  assert.deepEqual(result.findings.map((f) => `${f.file} -> ${f.specifier}: ${f.reason}`), [
    "scripts/a.mjs -> ./missing.mjs: does not resolve",
    "scripts/a.mjs -> ../tmp/out.mjs: resolves outside the shipped package"
  ]);
});

test("the shipped package is closed under relative imports", () => {
  
  const files = childProcess.execFileSync("git", ["ls-files"], { encoding: "utf8", cwd: new URL("../../", import.meta.url) }).split("\n").filter(Boolean);
  const root = new URL("../../", import.meta.url);
  const result = checkPackageClosure({
    files,
    packageFiles: pkg.files,
    exists: (rel) => fs.existsSync(new URL(rel, root)),
    read: (rel) => fs.readFileSync(new URL(rel, root), "utf8")
  });
  assert.deepEqual(result.findings, []);
});


import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyPack, buildPackPlan, validateManifest } from "../external-review-cli.mjs";
import { buildRepoMap, CHARS_PER_TOKEN } from "../repo-map.mjs";

// Regression tests for defects found in the 1.14.8 sweep of the standalone CLIs.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = (...parts) => path.join(root, ...parts);

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentchef-sweep-cli-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function write(base, relative, content) {
  const target = path.join(base, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
}
function repo(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "AgentChef Test");
  git(dir, "config", "user.email", "agentchef-test@example.invalid");
  git(dir, "config", "core.autocrlf", "false");
  for (const [relative, content] of Object.entries(files)) write(dir, relative, content);
  git(dir, "add", "."); git(dir, "commit", "-m", "base");
  return dir;
}

test("a review pack with a deleted file and a ..name file builds a valid manifest", (t) => {
  const temp = tempDir(t);
  const target = repo(path.join(temp, "repo"), { "kept.txt": "kept\n", "gone.txt": "gone\n", "..notes.txt": "notes\n" });
  fs.rmSync(path.join(target, "gone.txt"));
  const plan = buildPackPlan({ target, out: path.join(temp, "out") });
  assert.ok(plan.manifest.excluded.some((entry) => entry.reason === "deleted"));
  assert.ok(plan.manifest.files.some((entry) => entry.path === "..notes.txt"));
  applyPack(plan);
  assert.deepEqual([...validateManifest(plan.manifest)], []);
});

test("a repository folder with a space exports, and non-ASCII app names stay distinct", (t) => {
  const temp = tempDir(t);
  const target = path.join(temp, "Benim Projem");
  const paths = ["apps/ç/a.ts", "apps/ş/b.ts", "README.md"];
  for (const relative of paths) write(target, relative, `// ${relative}\n`);
  const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
  const manifest = path.join(temp, "review.json");
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: "1.0.0", reviewId: "20260809T120000Z-deadbeef", snapshot: { commit: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef", branch: "main", dirty: false }, files: paths.map((relative) => { const content = fs.readFileSync(path.join(target, relative)); return { path: relative, bytes: content.length, sha256: sha256(content) }; }), parts: [{ name: "review-bundle-part-001.txt", bytes: 1, sha256: sha256("x") }] }));
  const output = path.join(temp, "delivery");
  const result = spawnSync(process.execPath, [script("plugins", "agentchef", "skills", "gptpro", "scripts", "project-export.mjs"), "--target", target, "--manifest", manifest, "--out", output, "--apply"], { encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const names = JSON.parse(fs.readFileSync(path.join(output, "gptpro-context-manifest.json"), "utf8")).bundles.map((bundle) => bundle.name);
  assert.ok(names.includes("app") && names.includes("app-2"), names.join(", "));
});

test("skill-lifecycle accepts a ledger folder whose name starts with two dots", (t) => {
  const dir = tempDir(t);
  write(dir, "SKILL.md", "---\nname: sample\ndescription: Sample skill for the ledger path test.\n---\n\n# Sample\n");
  const result = spawnSync(process.execPath, [script("scripts", "skill-lifecycle.mjs"), "draft", "--source", path.join(dir, "SKILL.md"), "--ledger", path.join(fs.realpathSync(dir), "..ledger", "ledger.json")], { cwd: dir, encoding: "utf8", windowsHide: true });
  assert.doesNotMatch(result.stderr, /must stay inside/);
  assert.equal(result.status, 0, result.stderr);
});

test("the repository map keeps the whole omitted-files line inside its budget", (t) => {
  const dir = tempDir(t);
  for (let index = 0; index < 40; index += 1) write(dir, `file-${index}.mjs`, `export function symbolNumber${index}() {}\n`);
  for (let budget = 30; budget <= 120; budget += 7) {
    const map = buildRepoMap(dir, budget);
    assert.match(map, /\(\+\d+ more files omitted by budget\)\n$/);
    assert.ok(map.length <= budget * CHARS_PER_TOKEN, `${map.length} > ${budget * CHARS_PER_TOKEN}`);
  }
});

test("skill-usage-report refuses --file without a path", () => {
  const result = spawnSync(process.execPath, [script("scripts", "skill-usage-report.mjs"), "--file"], { encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--file needs a path/);
});

test("affected-test selection maps a changed file with a non-ASCII name", (t) => {
  const dir = repo(tempDir(t), {
    "package.json": JSON.stringify({ scripts: { check: "node --test scripts/tests/a.test.mjs scripts/tests/b.test.mjs" } }),
    "scripts/çalış.mjs": "export const a = 1;\n",
    "scripts/tests/a.test.mjs": "import \"../çalış.mjs\";\n",
    "scripts/tests/b.test.mjs": "export {};\n"
  });
  write(dir, "scripts/çalış.mjs", "export const a = 2;\n");
  const result = spawnSync(process.execPath, [script("scripts", "select-affected-tests.mjs"), "--list"], { cwd: dir, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /scripts\/tests\/a\.test\.mjs/);
  assert.doesNotMatch(result.stdout, /b\.test\.mjs/);
});

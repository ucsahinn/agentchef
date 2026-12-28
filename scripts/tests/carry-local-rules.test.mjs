import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tempDir } from "./fixtures/temp-dir.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const template = fs.readFileSync(path.join(root, "templates", "codex", "rules", "default.rules"), "utf8");
const marker = /# Local stricter rules carried over by AgentChef\./g;

function carry(oldText, newText = template) {
  const dir = tempDir("agentchef-carry-rules-");
  const oldFile = path.join(dir, "old.rules");
  const newFile = path.join(dir, "default.rules");
  fs.writeFileSync(oldFile, oldText, "utf8");
  fs.writeFileSync(newFile, newText, "utf8");
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "carry-local-rules.mjs"), oldFile, newFile], {
    encoding: "utf8",
    windowsHide: true
  });
  return { result, next: fs.readFileSync(newFile, "utf8"), files: fs.readdirSync(dir).sort() };
}

const push = "prefix_rule(pattern = [\"git\", \"push\"], decision = \"forbidden\")";
const deploy = "prefix_rule(\n    pattern = [\"terraform\", \"apply\"],\n    decision = \"prompt\",\n    justification = \"ask first\",\n)";
const local = [
  template,
  `${push}; prefix_rule(pattern = ["mytool"], decision = "allow")`,
  deploy,
  push,
  "prefix_rule(pattern = [\"othertool\"])",
  // Shipped by an earlier release and since retired: neither carried nor counted.
  "prefix_rule(pattern = [\"git\", \"diff\"], decision = \"allow\")",
  "prefix_rule(pattern = [\"powershell.exe\", \"-Command\"], decision = \"prompt\")"
].join("\n");

test("an update keeps the user's forbidden and prompt rules and never an allow rule", () => {
  const first = carry(local);
  assert.equal(first.result.status, 0, first.result.stderr);
  assert.equal(first.result.stdout.trim(), "2", "two local allow rules were left behind");
  assert.equal(first.next, `${template.trimEnd()}\n\n# Local stricter rules carried over by AgentChef.\n${push}\n${deploy}\n`);
  assert.deepEqual(first.files, ["default.rules", "old.rules"], "no temporary file is left");

  const again = carry(first.next);
  assert.equal(again.result.stdout.trim(), "0");
  assert.equal(again.next, first.next, "a repeated update does not duplicate a rule");
  assert.equal(again.next.match(marker).length, 1);

  const rerun = carry(local, first.next);
  assert.equal(rerun.next, first.next, "running twice on one file changes nothing");
});

test("a broad prompt that would shadow shipped allow rules is reported, not carried", () => {
  const run = carry(`${template}\nprefix_rule(pattern = ["npx"], decision = "prompt")\n`);
  assert.equal(run.result.status, 0, run.result.stderr);
  assert.equal(run.next, template);
  assert.match(run.result.stderr, /1 rule\(s\) not carried/);
});

test("an unreadable rules file leaves the new file untouched and fails", () => {
  const broken = [
    `${push}\nprefix_rule(pattern = ["unclosed"], decision = "forbidden"`,
    `${push}\nprefix_rule(pattern = ["a], decision = "forbidden")`,
    `${push}\nBLOCKED = ["curl"]\nprefix_rule(pattern = BLOCKED, decision = "forbidden")`,
    `${push}\nNO = "forbidden"\nprefix_rule(pattern = ["curl"], decision = NO)`,
    `${push}\u0000`
  ];
  for (const text of broken) {
    const run = carry(text);
    assert.equal(run.result.status, 1, `${text}\n${run.result.stdout}${run.result.stderr}`);
    assert.equal(run.next, template);
    assert.equal(run.result.stdout, "");
  }
  const badNew = carry(push, "prefix_rule(");
  assert.equal(badNew.result.status, 1);
  assert.equal(badNew.next, "prefix_rule(");
});

#!/usr/bin/env node
// An update replaces rules/default.rules. This adds the old file's own
// forbidden and prompt rules to the new one, and never an allow rule.
//
//   node scripts/carry-local-rules.mjs <old rules file> <new rules file>
//
// stdout: the number of the user's allow rules left behind (they are only in
// the old file). On any error the new file is untouched and the exit is not 0.
import fs from "node:fs";
import { classifyRule, isRetiredRule, readRulesStrict, ruleKey } from "./lib/approval-rules.mjs";
import { invokedDirectly } from "./lib/invoked-directly.mjs";

const marker = "# Local stricter rules carried over by AgentChef.";

export function carryLocalRules(oldText, newText) {
  const seen = new Set(readRulesStrict(newText).map(ruleKey));
  const carried = [];
  let allowLeftBehind = 0;
  let conflicting = 0;
  for (const rule of readRulesStrict(oldText)) {
    const key = ruleKey(rule);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isRetiredRule(rule)) continue;
    if (rule.decision === "allow") allowLeftBehind += 1;
    // A broad prompt would shadow the shipped exact allow rules, and verify and
    // repair reject it; a forbidden rule is never in that class.
    else if (classifyRule(rule)) conflicting += 1;
    else carried.push(rule.text);
  }
  let next = newText;
  if (carried.length > 0) {
    const eol = newText.includes("\r\n") ? "\r\n" : "\n";
    const base = newText.trimEnd();
    const head = base.split(/\r?\n/).includes(marker) ? base : `${base}${eol}${eol}${marker}`;
    next = `${[head, ...carried.map((rule) => rule.split(/\r?\n/).join(eol))].join(eol)}${eol}`;
  }
  return { next, carried: carried.length, allowLeftBehind, conflicting };
}

function main([oldFile, newFile, ...extra]) {
  if (!oldFile || !newFile || extra.length > 0) {
    process.stderr.write("Usage: node scripts/carry-local-rules.mjs <old rules file> <new rules file>\n");
    return 2;
  }
  const newText = fs.readFileSync(newFile, "utf8");
  const result = carryLocalRules(fs.readFileSync(oldFile, "utf8"), newText);
  if (result.next !== newText) {
    const temporary = `${newFile}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temporary, result.next, { encoding: "utf8", flag: "wx", mode: fs.statSync(newFile).mode & 0o777 });
      fs.renameSync(temporary, newFile);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  if (result.conflicting > 0) {
    process.stderr.write(`${result.conflicting} rule(s) not carried: a broad prompt would shadow shipped allow rules.\n`);
  }
  process.stdout.write(`${result.allowLeftBehind}\n`);
  return 0;
}

if (invokedDirectly(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

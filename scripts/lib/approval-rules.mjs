import fs from "node:fs";

// Rules an earlier release shipped and the current one does not, by pattern and
// decision: the same pattern with another decision is the user's own rule.
const retiredRules = new Set(JSON.parse(fs.readFileSync(new URL("../../templates/codex/retired-rules.json", import.meta.url), "utf8"))
  .rules.map((rule) => JSON.stringify([rule.pattern.map((value) => [value]), rule.decision])));

// What makes two rules the same rule: the prefixes matched and the decision.
export function ruleKey(rule) {
  return JSON.stringify([rule.alternatives || rule.pattern.map((value) => [value]), rule.decision]);
}

export function isRetiredRule(rule) {
  return retiredRules.has(ruleKey(rule));
}

// Codex reads rules as Starlark: a call may span lines, order its arguments
// freely, carry comments and either quote style, and list alternatives.
const token = /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[A-Za-z_]\w*|\s+|./g;
const closers = { "(": ")", "[": "]", "{": "}" };

function prefixRuleCalls(text) {
  const tokens = [...text.matchAll(token)].filter((match) => !/^(?:#|\s)/.test(match[0]));
  const calls = [];
  for (let start = 0; start < tokens.length; start += 1) {
    if (tokens[start][0] !== "prefix_rule" || tokens[start + 1]?.[0] !== "(") continue;
    const open = [];
    const args = [[]];
    for (let index = start + 1; index < tokens.length; index += 1) {
      const value = tokens[index][0];
      if (closers[value]) open.push(closers[value]);
      else if (value === open.at(-1)) open.pop();
      if (open.length === 0) {
        calls.push({ from: tokens[start].index, to: tokens[index].index, args });
        start = index;
        break;
      }
      if (open.length === 1 && value === ",") args.push([]);
      else if (index > start + 1) args.at(-1).push(value);
    }
  }
  return calls;
}

// A list of strings and nested lists; null for anything else.
function readList(tokens) {
  const json = tokens
    .filter((value, index) => !(value === "," && tokens[index + 1] === "]"))
    .map((value) => (value.startsWith("'") ? JSON.stringify(value.slice(1, -1).replace(/\\'/g, "'")) : value))
    .join("");
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

// No decision means allow. Anything but a plain string cannot be read: null.
function readDecision(tokens) {
  if (!tokens?.length || tokens.join("") === "None") return "allow";
  return tokens.length === 1 && /^["']/.test(tokens[0]) ? tokens[0].slice(1, -1) : null;
}

export function parsePrefixRules(text) {
  const rules = [];
  const lineAt = (offset) => text.slice(0, offset).split("\n").length;
  for (const call of prefixRuleCalls(text)) {
    const named = new Map(call.args.filter((arg) => arg[1] === "=").map((arg) => [arg[0], arg.slice(2)]));
    // Codex also takes pattern and decision by position.
    const positional = (index) => (call.args[index]?.[1] === "=" ? undefined : call.args[index]);
    const pattern = readList(named.get("pattern") || positional(0) || []);
    if (!pattern) continue;
    const lineNumber = lineAt(call.from);
    const endLineNumber = lineAt(call.to);
    rules.push({
      line: text.split(/\r?\n/).slice(lineNumber - 1, endLineNumber).map((line) => line.trim()).join("\n"),
      text: text.slice(call.from, call.to + 1),
      start: call.from,
      end: call.to + 1,
      lineNumber,
      endLineNumber,
      pattern: pattern.map((value) => String(value)),
      alternatives: pattern.map((value) => (Array.isArray(value) ? value.map(String) : [String(value)])),
      decision: readDecision(named.get("decision") || positional(1))
    });
  }
  return rules;
}

// Every rule of a file, or an error: for a caller that must not lose a rule it
// could not read.
export function readRulesStrict(source) {
  const fail = (reason) => { throw new Error(`Cannot read the rules file: ${reason}.`); };
  if (source.includes("\u0000")) fail("it is not a UTF-8 text file");
  const open = [];
  for (const [value] of source.matchAll(token)) {
    if (value === "\"" || value === "'") fail("a string is not closed");
    if (closers[value]) open.push(closers[value]);
    else if (Object.values(closers).includes(value) && open.pop() !== value) fail("its brackets do not match");
  }
  if (open.length > 0) fail("its brackets do not match");
  const rules = parsePrefixRules(source);
  if (rules.length !== prefixRuleCalls(source).length || rules.some((rule) => !["allow", "prompt", "forbidden"].includes(rule.decision))) {
    fail("a prefix_rule has a pattern or decision that is not written out");
  }
  return rules;
}

// Removes the matching calls only. Another statement on the same line stays; a
// line left empty, or with only the removed rule's comment, goes with it.
export function dropRules(text, rules) {
  const removed = new Uint8Array(text.length);
  for (const { start, end } of rules) {
    // The separator goes with the call: a line cannot start with ";".
    const after = /[ \t]*;[ \t]*/y;
    after.lastIndex = end;
    const to = after.test(text) ? after.lastIndex : end;
    const before = to === end ? /[ \t]*;[ \t]*$/.exec(text.slice(0, start)) : null;
    removed.fill(1, before ? before.index : start, to);
  }
  let offset = 0;
  return text.split("\n").flatMap((line) => {
    const start = offset;
    offset += line.length + 1;
    if (!removed.subarray(start, offset).includes(1)) return [line.replace(/\r$/, "")];
    const kept = line.split("").filter((_, index) => !removed[start + index]).join("").replace(/\r$/, "");
    if (/^\s*(?:#.*)?$/.test(kept)) return [];
    return [removed[start] ? kept.trimStart() : kept];
  }).join("\n");
}

export function significantRulesLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function formatPattern(pattern) {
  return `[${pattern.map((value) => JSON.stringify(value)).join(", ")}]`;
}

function samePattern(pattern, expected) {
  return pattern.length === expected.length && expected.every((value, index) => pattern[index] === value);
}

function isPowerShellCommandPrefix(pattern) {
  const commandIndex = pattern.findIndex((value) => value.toLowerCase() === "-command");
  return /(?:^|\\)powershell\.exe$/i.test(pattern[0] || "")
    && commandIndex >= 0
    && commandIndex === pattern.length - 1;
}

function isBroadNpxPrefix(pattern) {
  return samePattern(pattern, ["npx"])
    || samePattern(pattern, ["npx.cmd"])
    || samePattern(pattern, ["cmd.exe", "/c", "npx"])
    || samePattern(pattern, ["cmd.exe", "/d", "/s", "/c", "npx"]);
}

function isBroadGitConfigPrefix(pattern) {
  return samePattern(pattern, ["git", "config"]);
}

function isCredentialGhAuthAllow(pattern) {
  return samePattern(pattern, ["gh", "auth", "status"])
    || samePattern(pattern, ["gh", "auth", "token"])
    || samePattern(pattern, ["gh", "auth", "refresh"])
    || samePattern(pattern, ["gh", "auth", "setup-git"])
    || samePattern(pattern, ["gh", "auth", "switch"]);
}

function isGitConfigValueDumpAllow(pattern) {
  return samePattern(pattern, ["git", "config", "--get"])
    || samePattern(pattern, ["git", "config", "--get-all"])
    || samePattern(pattern, ["git", "config", "--list"])
    || samePattern(pattern, ["git", "config", "--show-origin"])
    || samePattern(pattern, ["git", "config", "--global", "--get"]);
}

function isBroadGhPrefix(pattern) {
  return samePattern(pattern, ["gh"]);
}

function isBroadNpmRunPrefix(pattern) {
  return samePattern(pattern, ["npm", "run"]) || samePattern(pattern, ["npm.cmd", "run"]);
}

function isRepositoryControlledNpmAllow(pattern) {
  const executable = (pattern[0] || "").toLowerCase();
  if (executable !== "npm" && executable !== "npm.cmd") return false;
  const command = (pattern[1] || "").toLowerCase();
  return command === "run" || command === "test" || command === "audit";
}

function isMutableGitFamilyAllow(pattern) {
  return samePattern(pattern, ["git", "branch"])
    || samePattern(pattern, ["git", "remote"])
    || samePattern(pattern, ["git", "tag"])
    || samePattern(pattern, ["git", "fetch"]);
}

function isDestructiveAllow(pattern) {
  const destructiveCommands = new Set([
    "Remove-Item",
    "rm",
    "del",
    "git reset",
    "git checkout",
    "git restore",
    "git push",
    "npm install",
    "npm.cmd install",
    "npm publish",
    "npm.cmd publish"
  ]);
  const first = pattern[0] || "";
  const pair = `${pattern[0] || ""} ${pattern[1] || ""}`.trim();
  return destructiveCommands.has(first) || destructiveCommands.has(pair);
}

// Every concrete prefix a rule with alternative lists stands for.
function expandPattern(alternatives) {
  return alternatives.reduce((prefixes, choices) => prefixes.flatMap((prefix) => choices.map((choice) => [...prefix, choice])), [[]]);
}

export function classifyRule(rule) {
  for (const pattern of rule.alternatives ? expandPattern(rule.alternatives) : [rule.pattern]) {
    const reason = classifyPattern(pattern, rule.decision);
    if (reason) return reason;
  }
  return isRetiredRule(rule) ? "retired AgentChef rule; the shipped rules no longer include it" : null;
}

function classifyPattern(pattern, decision) {

  if (decision === "allow") {
    if (isBroadGhPrefix(pattern)) return "broad gh allow would permit external GitHub writes";
    if (isCredentialGhAuthAllow(pattern)) return "GitHub auth commands can expose or change credentials and must not be auto-allowed";
    if (isBroadNpxPrefix(pattern)) return "broad npx allow would permit arbitrary package execution";
    if (isBroadGitConfigPrefix(pattern)) return "broad git config allow would permit config mutation";
    if (isGitConfigValueDumpAllow(pattern)) return "broad git config value dumps can expose credential-bearing config and must not be auto-allowed";
    if (isPowerShellCommandPrefix(pattern)) return "broad PowerShell wrapper allow would permit arbitrary shell actions";
    if (isBroadNpmRunPrefix(pattern)) return "broad npm run allow would permit arbitrary repository scripts";
    if (isRepositoryControlledNpmAllow(pattern)) return "repository-controlled npm scripts and audit mutation must not be auto-allowed";
    if (isMutableGitFamilyAllow(pattern)) return "mutable Git command family must not be broadly auto-allowed";
    if (isDestructiveAllow(pattern)) return "destructive or external-write command must not be auto-allowed";
  }

  if (decision === "prompt") {
    if (isBroadGhPrefix(pattern)) return "broad gh prompt shadows exact read-only GitHub allow rules";
    if (isBroadNpxPrefix(pattern)) return "broad npx prompt shadows exact MCP and skill helper allow rules";
    if (isBroadGitConfigPrefix(pattern)) return "broad git config prompt shadows exact read-only config allow rules";
    if (isPowerShellCommandPrefix(pattern)) return "broad PowerShell wrapper prompt shadows exact read-only PowerShell allow rules";
  }

  return null;
}

export function findProblemRules(text, { sourceText = null } = {}) {
  const sourceLines = sourceText
    ? new Set([...significantRulesLines(sourceText), ...parsePrefixRules(sourceText).map((rule) => rule.line)])
    : null;
  return parsePrefixRules(text)
    .filter((rule) => !sourceLines || !sourceLines.has(rule.line))
    .map((rule) => ({ ...rule, reason: classifyRule(rule) }))
    .filter((rule) => rule.reason);
}

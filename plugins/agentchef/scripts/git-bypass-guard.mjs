#!/usr/bin/env node
// PreToolUse hook for shell tools (Bash, PowerShell). Blocks commands that
// switch off Git hooks, and with them the pre-commit secret scan the global Git
// guards install: `--no-verify`, `git commit -n`, a one-shot or persistent
// `core.hooksPath` change, and the same flags hidden in a variable, a split
// string, a caret- or quote-split word, a nested shell, or an -EncodedCommand.
//
// It reads only the tool input, stores nothing, and never blocks what it cannot
// read: on unknown input it exits 0 and lets the CLI decide.
// AGENTCHEF_GIT_BYPASS_GUARD=off disables it for a process.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { hookEnabled } from "./hook-flags.mjs";

const SHELL_TOOLS = new Set(["bash", "powershell", "shell", "local_shell", "exec_command"]);
// Git verbs that run client-side hooks a `--no-verify` would skip.
const HOOK_VERBS = /\bgit(?:\.exe)?\b[^;&|\n]*?\b(?:commit|push|merge|am|rebase|cherry-pick|revert)\b/i;
const READ_ONLY_CONFIG = /--get(?:-all|-regexp)?\b|--list\b|--show-origin\b|(?:^|\s)-l(?=\s|$)/i;
const CONFIG_WRITE = /--unset(?:-all)?\b|--add\b|--replace-all\b|--remove-section\b|^\s*(?:unset|remove-section|rename-section)\b/i;

function commandText(toolInput) {
  const command = toolInput?.command;
  if (typeof command === "string") return command;
  if (Array.isArray(command)) return command.map((part) => String(part)).join(" ");
  return "";
}

// PowerShell -EncodedCommand payloads are UTF-16LE base64; decode them so the
// flags inside are seen.
function decodedPayloads(text) {
  const out = [];
  for (const match of text.matchAll(/(?:^|\s)-e(?:nc(?:odedcommand)?)?\s+["']?([A-Za-z0-9+/=]{8,})/gi)) {
    try { out.push(Buffer.from(match[1], "base64").toString("utf16le")); } catch { /* not base64 */ }
  }
  return out;
}

function normalize(text) {
  return text
    .replace(/(\s-[a-z]*m)(?=["'])/g, "$1 ")          // -m"note" is -m "note"
    .replace(/["']\s*\+\s*["']/g, "")               // "--no-" + "verify"
    .replace(/(?<=[\w-])[`^]+(?=[\w-])/g, "")        // --no-ve^rify, --no-ve`rify
    .replace(/(?<=[\w-])["']+(?=[\w-])/g, "")        // --no-ve"ri"fy
    .replace(/(?<=\w)\\+(?=\w)/g, "");                // core.hooks\Path
}

// A commit message may mention the flags; drop -m/--message values before
// matching. A quoted-delimiter heredoc body is literal text, so it is dropped
// too. A value that still runs a command substitution is kept and checked.
// A double-quoted value may hold a $(command) with quotes of its own.
const QUOTED = String.raw`"(?:[^"\\$]|\\.|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'[^']*'`;
const MESSAGE = new RegExp(String.raw`(?:^|\s)(-[a-z]*m|--message)(?:=|\s+)(${QUOTED}|[^\s;&|]+)`, "g");
// Only git's own -C names a folder; for pwsh -C is the command to run. The value
// ends at the first quote: PowerShell reads the backslash in "C:\repo\" literally.
const GIT_OPTION_VALUE = new RegExp(String.raw`(\b[Gg][Ii][Tt](?:\.exe)?\s+(?:-[Cc]\s+[^\s"'()]+\s+|-(?![Cc]\s)[\w.-]+(?:=\S+)?\s+)*?-(?:C\s+|c\s+[\w.-]+=))("(?:[^"$]|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'[^']*'|\$\([^()]*\))`, "g");
function withoutMessages(text) {
  const executed = [];
  const keepExecuted = (value) => { if (/\$\(|`/.test(value)) executed.push(value); };
  let rest = text
    .replace(/<<-?\s*(['"])(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\b/g, " ")
    .replace(/[\\`]\r?\n/g, " ")                      // a continued line is one command
    .replace(MESSAGE, (match, flag, value) => {
      keepExecuted(value);
      return flag !== "--message" && skipsHooks(flag) ? " -n " : " ";
    });
  // A folder or a -c value may hold ( ) & ; and git takes several, one per pass.
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(GIT_OPTION_VALUE, (match, head, value) => {
      // An alias passed with -c can itself hold a git command.
      if (/=$/.test(head)) executed.push(value.slice(1, -1)); else keepExecuted(value);
      return `${head}dir`;
    });
  }
  return [rest, ...executed].join("\n");
}

// True when a cluster of short commit flags holds -n. Letters after a flag
// that takes a value (-mnote, -uno) belong to that value.
function skipsHooks(token) {
  const flags = /^-([a-zA-Z]+)/.exec(token)?.[1].split(/[mFCctuS]/)[0] || "";
  return flags.includes("n");
}

// Printing or searching for a command does not run it: the quoted arguments of
// a leading echo/printf/grep/rg are dropped. Anything that could still run the
// text (a substitution, eval, a pipe into something other than a text filter, a
// redirect to a file) keeps the whole command checked.
const TEXT_FILTER = /^\s*(?:head|tail|wc|grep|egrep|rg|sort|uniq|cut|nl|Select-String|Select-Object|Measure-Object)\b/i;
function withoutPrintedText(text) {
  if (/\$\(|`|\\["']|[<>]\(|\b(?:eval|iex|Invoke-Expression|xargs)\b/i.test(text)) return text;
  // rg can start a program of its own for every file it reads.
  if (/\brg\b[^;&|\n]*--(?:pre|hostname-bin)\b/i.test(text)) return text;
  const unquoted = text.replace(/"[^"\n]*"|'[^'\n]*'/g, "''");
  if (/>/.test(unquoted.replace(/\d?>\s*(?:&\d|\/dev\/null|\$null)/g, ""))) return text;
  if (unquoted.replace(/\|\|/g, ";").split("|").slice(1).some((part) => !TEXT_FILTER.test(part))) return text;
  return text.replace(/(^|[;&|\n])(\s*(?:echo|printf|grep|egrep|rg|Write-Output|Write-Host|Select-String)\b)((?:"[^"\n]*"|'[^'\n]*'|[^;&|\n"'])*)/gi,
    (match, lead, head, rest) => lead + head + rest.replace(/"[^"\n]*"|'[^'\n]*'/g, "''"));
}

// "git", then global options (-C dir, -c key=value, --flags), then the verb.
function gitVerb(segment, verb) {
  return segment.match(new RegExp(String.raw`\bgit(?:\.exe)?(?:\s+(?:-[Cc]\s+(?:"[^"\n]*"|'[^'\n]*'|[^\s"']\S*)|--[\w-]+(?:=\S+)?|-(?![Cc]\s)[a-zA-Z]+))*\s+` + verb + String.raw`\b(.*)$`, "i"));
}

function segments(text) {
  return text.split(/[;&|\n()]+/);
}

function commitShortNoVerify(text) {
  for (const segment of segments(text)) {
    const match = gitVerb(segment, "commit");
    if (!match) continue;
    if (match[1].split(/\s+/).some(skipsHooks)) return true;
  }
  return false;
}

// core.hooksPath changes: a one-shot -c or --config-env, a config-variable
// environment pair, or a git config call that writes (a value or an unset).
function hooksPathChange(text) {
  if (/(?:^|\s)(?:-c\s*["']?|--config-env[=\s]["']?)core\.hookspath/i.test(text)) return true;
  if (/GIT_CONFIG_(?:KEY_\d+|PARAMETERS)\b[^\n;]*core\.hookspath/i.test(text)) return true;
  for (const segment of segments(text)) {
    const match = gitVerb(segment, "config");
    if (match && /(?:remove|rename)-section\s+["']?core\b/i.test(match[1])) return true;
    if (!match || !/core\.hookspath/i.test(match[1])) continue;
    if (CONFIG_WRITE.test(match[1])) return true;
    if (READ_ONLY_CONFIG.test(match[1])) continue;
    const afterKey = match[1].split(/core\.hookspath/i)[1].replace(/\d?[<>]+\s*\S*/g, "");
    if (/\S/.test(afterKey.replace(/^["']/, ""))) return true;
  }
  return false;
}

// An assignment that turns off global config or a hook manager (HUSKY=0,
// $env:HUSKY=0, export, set, SetEnvironmentVariable). A path such as .husky/x
// is not an assignment.
const OVERRIDE_ASSIGNMENT = /(?:(?:^|[\s;&|(])(?:\$env:)?(?:GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM)|HUSKY)\s*=)|SetEnvironmentVariable\(\s*["'](?:GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM)|HUSKY)["']/i;

export function decide(input, env = process.env) {
  if (!hookEnabled("git-bypass-guard", env)) return null;
  if (env.AGENTCHEF_GIT_BYPASS_GUARD === "off") return null;
  if (!input || typeof input !== "object") return null;
  // Codex names its shell tool differently across releases; any tool input that
  // carries a command is checked.
  const command = input.tool_input?.command;
  if (/^apply_?patch$/i.test(String(input.tool_name || ""))) return null; // its command is file text
  if (!SHELL_TOOLS.has(String(input.tool_name || "").toLowerCase()) && typeof command !== "string" && !Array.isArray(command)) return null;
  const raw = commandText(input.tool_input);
  if (!raw) return null;
  const text = normalize([raw, ...decodedPayloads(raw)].join("\n"));
  const checked = withoutPrintedText(withoutMessages(text));
  const block = (what) => `agentchef git guard: blocked ${what}. Git hooks, including the pre-commit secret scan, must run. If you really mean to skip them, run the command yourself in your own terminal.`;

  // Git accepts any unambiguous prefix of a long option, so --no-ve and
  // --no-verif skip hooks too; a flag built from a variable is treated alike.
  if (HOOK_VERBS.test(checked) && /--no-ve(?:r(?:i(?:f(?:y)?)?)?)?(?![\w-])|--no-[$%{(]/i.test(checked)) return block("--no-verify");
  if (HOOK_VERBS.test(checked) && OVERRIDE_ASSIGNMENT.test(checked)) return block("a Git config or hook-manager override around a hook-running command");
  if (/\b(?:rm|rmdir|del|erase|mv|move|ren|rename|Remove-Item|Move-Item|Rename-Item|ri|mi|rni)\b[^;&|\n]*(?:\.git[\\/]+hooks|\.githooks)\b/i.test(checked)) return block("removing or moving the Git hooks directory");
  if (commitShortNoVerify(checked)) return block("git commit -n (no-verify)");
  if (hooksPathChange(checked)) return block("a core.hooksPath change");
  return null;
}

function main() {
  let raw = "";
  try { raw = fs.readFileSync(0, "utf8"); } catch { return; }
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  let reason = null;
  try { reason = decide(input); } catch { return; }
  if (!reason) return;
  // Exit code 2 blocks the tool call and shows stderr to the caller.
  process.stderr.write(`${reason}\n`);
  process.exitCode = 2;
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) main();

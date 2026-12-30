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
const HOOK_VERBS = /\bgit(?:\.exe)?\b[^;&|\n]*?\b(?:commit|push|pull|merge|am|rebase|cherry-pick|revert)\b/i;
const READ_ONLY_CONFIG = /--get(?:-all|-regexp)?\b|--list\b|--show-origin\b|(?:^|\s)-l(?=\s|$)/i;
const CONFIG_WRITE = /--unset(?:-all)?\b|--add\b|--replace-all\b|--remove-section\b|(?:^|\s)(?:unset|remove-section|rename-section)(?=\s)/i;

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
  // PowerShell takes any prefix of -EncodedCommand, and -ec.
  for (const match of text.matchAll(/(?:^|\s)-(e[a-z]*)\s+["']?([A-Za-z0-9+/=]{8,})/gi)) {
    const flag = match[1].toLowerCase();
    if (flag !== "ec" && !"encodedcommand".startsWith(flag)) continue;
    try { out.push(Buffer.from(match[2], "base64").toString("utf16le")); } catch { /* not base64 */ }
  }
  return out;
}

function normalize(text) {
  return text
    // git called by its full path, or quoted, is still git. The quoted text stays
    // on a line of its own: it may be a command that only ends in such a path.
    .replace(/(["'])((?:[A-Za-z]:|[\\/~.$])[^"'\n]*[\\/]git(?:\.exe)?)\1(?=\s)/gi, "$2\ngit")
    // Both patterns start only where a word or a line starts, so long input stays linear.
    .replace(/(?<![^\s"';&|()=])[^\s"';&|()=]*\\git(?:\.exe)?(?=\s)/gi, "git")
    .replace(/(^|[;&|(\n][^\S\n]*)(["'])git(?:\.exe)?\2(?=\s)/gi, "$1git")
    .replace(/(\s-(?:[a-z]*m|C))(?=["'])/g, "$1 ")     // -m"note" is -m "note"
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
// A cluster with c in it (bash -cm, pwsh -com) names a command to run. A command is
// read in more than one way, see decide.
const messagePattern = (quoted, space) => new RegExp(String.raw`(?:^|\s)(-[abd-z]*m|--(?:message|body|title|notes))(?:=|${space}+)(${quoted}|[^\s;&|]+)`, "g");
const MESSAGE = messagePattern(QUOTED, String.raw`\s`);
const LINE_MESSAGE = messagePattern(QUOTED, String.raw`[^\S\n]`); // the value ends with its line
// PowerShell escapes with a backtick and reads a backslash literally.
const PS_MESSAGE = messagePattern(String.raw`"(?:[^"\x60$]|\x60[\s\S]|""|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'(?:[^']|'')*'`, String.raw`[^\S\n]`);
// Only git's own -C names a folder; for pwsh -C is the command to run. The value
// ends at the first quote: PowerShell reads the backslash in "C:\repo\" literally.
const GIT_OPTION_VALUE = new RegExp(String.raw`(\b[Gg][Ii][Tt](?:\.exe)?\s+(?:-[Cc]\s+[^\s"'()]+\s+|-(?![Cc]\s)[^\s"'()]+\s+)*?-(?:C\s*|c\s+[\w.-]+=))("(?:[^"$]|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'[^']*'|\$\([^()]*\))`, "g");
// A heredoc whose reader is a shell is run, not stored.
const SHELL_NAME = String.raw`(?:[^\s;&|]*[\\/])?(?:bash|sh|zsh|dash|ksh|pwsh|powershell|cmd|ssh)(?:\.exe)?\b`;
const SHELL_READS = new RegExp(String.raw`^\s*(?:\w+=\S*\s+|(?:sudo|env|exec|command|time|nohup)\s+)*${SHELL_NAME}`, "i");
const SHELL_AFTER = new RegExp(String.raw`\|\s*(?:sudo\s+)?${SHELL_NAME}`, "i");
// True when an opener may sit in a quoted string or a comment, so it opens nothing.
// A $( starts fresh: -m "$(cat <<'EOF' is a heredoc. When unsure, say yes.
function insideText(before, tail) {
  const inner = before.slice(before.lastIndexOf("$(") + 1);
  const line = inner.includes(")") ? before : inner;
  const odd = (part, quote) => part.split(quote).length % 2 === 0;
  return /(?:^|\s)#/.test(line.replace(/"[^"]*"|'[^']*'/g, "''")) || odd(line, '"') || odd(line, "'") || (line === before && odd(tail, '"'));
}
// Drops the body of each quoted-delimiter heredoc that is only stored. Any doubt
// about where a body ends keeps the whole text, so it is all checked. Line ends
// are looked up, not searched for again from every opener: the scan stays linear.
function withoutStoredHeredocs(text, raw) {
  const words = new Map(); // first word of a line -> where those lines are, in order
  for (const line of text.matchAll(/\n[^\S\n]*(\w+)\b([^\n]*)/g)) {
    if (!words.has(line[1])) words.set(line[1], []);
    words.get(line[1]).push({ at: line.index, end: line.index + line[0].length, exact: line[2].trim() === "" });
  }
  const rawLines = new Map();
  for (const line of raw.split("\n")) rawLines.set(line.trim(), (rawLines.get(line.trim()) ?? 0) + 1);
  const exact = new Map(); // counted once per word, however many heredocs reuse it
  for (const [word, lines] of words) exact.set(word, lines.filter((line) => line.exact).length);
  let out = "", kept = 0, resume = 0, lineEnd = -1;
  for (const opener of text.matchAll(/(?<!<)<<-?\s*(['"])(\w+)\1/g)) {
    if (opener.index < resume) continue;
    const after = opener.index + opener[0].length;
    if (lineEnd < after) lineEnd = text.indexOf("\n", after);
    if (lineEnd < 0) break;
    const lines = words.get(opener[2]) ?? [];
    let low = 0, high = lines.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lines[middle].at < lineEnd) low = middle + 1;
      else high = middle;
    }
    const closer = lines[low];
    if (!closer) continue;
    // Normalizing can turn another line into the end word: count them in the raw text.
    if (!closer.exact || exact.get(opener[2]) !== (rawLines.get(opener[2]) ?? 0)) return text;
    const line = text.slice(text.lastIndexOf("\n", opener.index) + 1, opener.index);
    const tail = text.slice(after, lineEnd);
    if (insideText(line, tail)) return text;
    resume = closer.end;
    if (/\b(?:eval|source)\b/.test(line) || SHELL_READS.test(line.split(/[;&|(]/).pop()) || SHELL_AFTER.test(tail)) continue;
    out += `${text.slice(kept, opener.index)} ${tail}`; // the rest of the opening line still runs
    kept = closer.end;
  }
  return out + text.slice(kept);
}
function withoutMessages(text, raw, message) {
  const executed = [];
  let rest = withoutStoredHeredocs(text, raw)
    .replace(/[\\`]\r?\n/g, " ")                      // a continued line is one command
    .replace(message, (match, flag, value) => {
      if (/\$\(|`/.test(value)) executed.push(value);
      return skipsHooks(flag) ? " -n " : " ";
    });
  // A folder or a -c value may hold ( ) & ; and git takes several, one per pass.
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(GIT_OPTION_VALUE, (match, head, value) => {
      executed.push(`git ${value.slice(1, -1)}`); // an alias or a substitution can hold a git command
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
  return text.replace(/(^|[;&|\n])([^\S\n]*(?:echo|printf|grep|egrep|rg|Write-Output|Write-Host|Select-String)\b)((?:"[^"\n]*"|'[^'\n]*'|[^;&|\n"'])*)/gi,
    (match, lead, head, rest) => lead + head + rest.replace(/"[^"\n]*"|'[^'\n]*'/g, "''"));
}

// "git", then global options (-C dir, -c key=value, --flags), then the verb.
function gitVerb(segment, verb) {
  return segment.match(new RegExp(String.raw`\bgit(?:\.exe)?(?:\s+(?:-[Cc]\s+(?:"[^"\n]*"|'[^'\n]*'|[^\s"']\S*)|--[\w-]+(?:=\S+)?|-[Cc](?:"[^"\n]*"|'[^'\n]*')|-(?![Cc]["'\s]|-)\S+))*\s+` + verb + String.raw`\b(.*)$`, "i"));
}

function segments(text) {
  return text.split(/[;&|\n()]+/);
}

function commitShortNoVerify(text) {
  for (const segment of segments(text)) {
    const match = gitVerb(segment, "commit");
    if (!match) continue;
    // The shell joins '-n', $'-n', "-"n and \-n into -n; \'-n\' stays quoted text.
    if (match[1].split(/\s+/).some((token) => skipsHooks(token.replace(/^\$(?=')/, "").replace(/(?<!\\)["']/g, "").replace(/[\\\x60](?=[\w-])/g, "")))) return true;
  }
  return false;
}

// core.hooksPath changes: a one-shot -c or --config-env, a config-variable
// environment pair, or a git config call that writes (a value or an unset).
function hooksPathChange(whole) {
  // A search for the setting (grep -c core.hooksPath file) does not change it.
  const text = whole.replace(/(^|[;&|\n])[^\S\n]*(?:grep|egrep|rg)\b[^;&|\n]*/gi, (match, lead) => (/[(`]|--(?:pre|hostname-bin)\b/.test(match) ? match : lead));
  if (/(?:^|\s)(?:-c\s*["']?|--config-env[=\s]["']?)core\.hookspath/i.test(text)) return true;
  if (/GIT_CONFIG_(?:KEY_\d+|PARAMETERS)\b[^\n;]*core\.hookspath/i.test(text)) return true;
  for (const segment of segments(text)) {
    const match = gitVerb(segment, "config");
    if (match && /(?:remove|rename)-section\s+["']?core\b/i.test(match[1])) return true;
    if (!match || !/core\.hookspath/i.test(match[1])) continue;
    if (CONFIG_WRITE.test(match[1])) return true;
    if (READ_ONLY_CONFIG.test(match[1])) continue;
    const afterKey = match[1].split(/core\.hookspath/i)[1].replace(/\s#.*$/, "").replace(/\d?[<>]+\s*\S*/g, "");
    if (/\S/.test(afterKey.replace(/^["']/, ""))) return true;
  }
  return false;
}

const REMOVES = /(?<![-.\w])(?:rm|rmdir|rd|unlink|del|erase|mv|move|ren|rename|Remove-Item|Move-Item|Rename-Item|ri|mi|rni)\b/i;
const HOOKS_DIRECTORY = /(?:\.git[\\/]+hooks|\.githooks)\b/i;
// Only the first such word of a command matters; its tail holds the later ones.
function removesHooksDirectory(text) {
  return text.split(/[;&|\n]/).some((part) => {
    const match = REMOVES.exec(part);
    return match !== null && HOOKS_DIRECTORY.test(part.slice(match.index + match[0].length));
  });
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
  const source = [raw, ...decodedPayloads(raw)].join("\n");
  const text = normalize(source);
  // Where a message ends depends on the shell and is a guess, so every reading is
  // checked and any of them can block. Add a reading here; never narrow one.
  const patterns = String(input.tool_name || "").toLowerCase() === "powershell" ? [MESSAGE, LINE_MESSAGE, PS_MESSAGE] : [MESSAGE, LINE_MESSAGE];
  for (const pattern of patterns) {
    const reason = findBypass(withoutPrintedText(withoutMessages(text, source, pattern)).replace(QUOTED_VERB, "$2"));
    if (reason) return reason;
  }
  return null;
}

// git "commit" is git commit.
const QUOTED_VERB = /(?<=\s)(["'])(commit|push|merge|rebase|am|cherry-pick|config)\1(?=\s|$)/g;

function findBypass(checked) {
  const block = (what) => `agentchef git guard: blocked ${what}. Git hooks, including the pre-commit secret scan, must run. If you really mean to skip them, run the command yourself in your own terminal.`;

  // Git accepts any unambiguous prefix of a long option, so --no-ve and
  // --no-verif skip hooks too; a flag built from a variable is treated alike.
  if (HOOK_VERBS.test(checked) && /--no-ve(?:r(?:i(?:f(?:y)?)?)?)?(?![\w-])|--no-[$%{(]/i.test(checked)) return block("--no-verify");
  if (HOOK_VERBS.test(checked) && OVERRIDE_ASSIGNMENT.test(checked)) return block("a Git config or hook-manager override around a hook-running command");
  if (removesHooksDirectory(checked)) return block("removing or moving the Git hooks directory");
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

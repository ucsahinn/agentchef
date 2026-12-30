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
const QUOTED = String.raw`\$'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\$]|\\.|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'[^']*'`;
// A cluster with c in it (bash -cm, pwsh -com) runs what follows; it is no message.
const MESSAGE = new RegExp(String.raw`(?:^|\s)(-(?![a-z]*c)[a-z]*m|--(?:message|body|title|notes))(?:=|\s+)(${QUOTED}|[^\s;&|]+)`, "g");
// Only git's own -C names a folder; for pwsh -C is the command to run. The value
// ends at the first quote: PowerShell reads the backslash in "C:\repo\" literally.
const GIT_OPTION_VALUE = new RegExp(String.raw`(\b[Gg][Ii][Tt](?:\.exe)?\s+(?:-[Cc]\s+[^\s"'()]+\s+|-(?![Cc]\s)[^\s"'()]+\s+)*?-(?:C\s*|c\s+[\w.-]+=))("(?:[^"$]|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'[^']*'|\$\([^()]*\))`, "g");
// A heredoc whose reader is a shell is run, not stored.
const SHELL_NAME = String.raw`(?:[^\s;&|]*[\\/])?(?:bash|sh|zsh|dash|ksh|pwsh|powershell|cmd|ssh)(?:\.exe)?\b`;
const SHELL_READS = new RegExp(String.raw`^\s*(?:\w+=\S*\s+|(?:sudo|env|exec|command|time|nohup)\s+)*${SHELL_NAME}`, "i");
const SHELL_AFTER = new RegExp(String.raw`\|\s*(?:sudo\s+)?${SHELL_NAME}`, "i");
// An opener after an open quote or a comment sign opens nothing. A $( starts
// fresh, so -m "$(cat <<'EOF' is still a heredoc. When unsure, say yes.
function insideText(before, tail) {
  const inner = before.slice(before.lastIndexOf("$(") + 1);
  const line = inner.includes(")") ? before : inner;
  const odd = (part, quote) => part.split(quote).length % 2 === 0;
  return /(?:^|\s)#/.test(line) || odd(line, '"') || odd(line, "'") || (line === before && odd(tail, '"'));
}
// Drops the body of each quoted-delimiter heredoc that is only stored. An opener
// with no terminator drops nothing. Terminators and line ends are looked up, not
// searched for again from every opener, so the scan stays linear.
function withoutStoredHeredocs(text) {
  const closers = new Map(); // word at a line start -> where those lines are, in order
  for (const line of text.matchAll(/\n[^\S\n]*(\w+)\b/g)) {
    if (!closers.has(line[1])) closers.set(line[1], []);
    closers.get(line[1]).push({ at: line.index, end: line.index + line[0].length });
  }
  let out = "", kept = 0, resume = 0, lineEnd = -1;
  for (const opener of text.matchAll(/<<-?\s*(['"])(\w+)\1/g)) {
    const after = opener.index + opener[0].length;
    if (opener.index < resume) continue;
    if (lineEnd < after) lineEnd = text.indexOf("\n", after);
    if (lineEnd < 0) break;
    const lines = closers.get(opener[2]) ?? [];
    let low = 0, high = lines.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lines[middle].at < lineEnd) low = middle + 1;
      else high = middle;
    }
    const closer = lines[low];
    if (!closer) continue;
    resume = closer.end;
    const before = text.slice(text.lastIndexOf("\n", opener.index) + 1, opener.index).split(/[;&|(]/).pop();
    const tail = text.slice(after, lineEnd);
    if (insideText(text.slice(text.lastIndexOf("\n", opener.index) + 1, opener.index), tail)) continue;
    if (SHELL_READS.test(before) || SHELL_AFTER.test(tail)) continue;
    out += `${text.slice(kept, opener.index)} ${tail}`; // the rest of the opening line still runs
    kept = closer.end;
  }
  return out + text.slice(kept);
}
// PowerShell escapes with a backtick and reads a backslash literally.
const PS_QUOTED = String.raw`"(?:[^"\x60$]|\x60[\s\S]|""|\$(?!\()|\$\((?:[^()]|\([^()]*\))*\))*"|'(?:[^']|'')*'`;
const PS_MESSAGE = new RegExp(MESSAGE.source.replace(QUOTED, () => PS_QUOTED), MESSAGE.flags);
// The shell drops the quotes around a whole word: '-n' and $'-n' reach git as -n,
// "commit" as commit. A search or print command keeps its quotes, so that its
// pattern is still recognised as text further down.
const QUOTED_WORD = /(?<!\S)\$?(["'])(-[a-zA-Z]+|--[\w-]+|commit|config)\1(?![^\s;&|)])/g;
const PRINTS = /^\s*(?:echo|printf|grep|egrep|rg|Write-Output|Write-Host|Select-String)\b/i;
function unquoteWords(text) {
  return text.split(/([;&|\n])/).map((part) => (PRINTS.test(part) ? part : part.replace(QUOTED_WORD, "$2"))).join("");
}

// PowerShell tokens that may hold an @' which opens nothing, and the here-strings
// themselves. An unterminated token takes the rest, so the scan stays linear.
const PS_TOKEN = /\x60[\s\S]|<#[\s\S]*?(?:#>|$)|(?<![^\s;|&(){},"'])#[^\n]*|(?<![^\s;|&(){},=])@(["'])[ \t\r]*(?=\n)(?:[\s\S]*?\n\1@|[\s\S]*$)|'(?:[^']|'')*(?:'|$)|"(?:[^"\x60]|\x60[\s\S]|"")*(?:"|$)/g;
// Narrow on purpose: the statement itself starts with git or gh, names a command
// that takes a message, and the here-string is a separate argument of the flag.
const MESSAGE_SLOT = /^\s*(?:["'][^"'\n]*[\\/]|[^\s"']*[\\/])?(?:git|gh)(?:\.exe)?["']?\s(?:[^\n]*?\s)?(?:commit|tag|merge|notes|stash|pr|issue|release)\s(?:[^\n]*\s)?(?:-(?![a-z]*c)[a-z]*m|--(?:message|body|title|notes))\s+$/;
// A here-string given to git or gh as a message is stored text. Any other one may
// be run (iex, a shell, a variable), and an expandable one with $( ) does run.
function withoutHereStringMessages(text) {
  return text.replace(PS_TOKEN, (token, quote, offset, whole) => {
    if (!quote || !token.endsWith(`\n${quote}@`) || (quote === '"' && token.includes("$("))) return token;
    const parts = whole.slice(Math.max(0, offset - 500), offset).replace(/\x60\r?\n/g, " ").split(/[;|&\n]/);
    // A statement longer than the look-back has no known start: keep the text.
    if (offset > 500 && parts.length === 1) return token;
    return MESSAGE_SLOT.test(parts.pop()) ? "''" : token;
  });
}

function withoutMessages(text, powershell) {
  const executed = [];
  const joined = withoutStoredHeredocs(text).replace(/[\\`]\r?\n/g, " "); // a continued line is one command
  let rest = unquoteWords(joined)
    .replace(powershell ? PS_MESSAGE : MESSAGE, (match, flag, value) => {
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
    // The shell joins "-"n and -\n back into -n; PowerShell does so for `-n.
    if (match[1].split(/\s+/).some((token) => skipsHooks(token.replace(/["'\\`]/g, "")))) return true;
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
  const powershell = String(input.tool_name || "").toLowerCase() === "powershell";
  const source = powershell ? withoutHereStringMessages(raw) : raw;
  const text = normalize([source, ...decodedPayloads(raw)].join("\n"));
  const checked = withoutPrintedText(withoutMessages(text, powershell));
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

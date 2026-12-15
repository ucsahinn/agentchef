import vm from "node:vm";

// R2 and R25: lints for skill markdown that ships to both Claude Code and Codex.
export const CODEX_FRONTMATTER_ALLOWLIST = new Set(["name", "description", "disable-model-invocation"]);
export const MAX_SKILL_LINES = 800;
const CLAUDE_ONLY_TOKENS = ["${CLAUDE_PLUGIN_ROOT}", "${CLAUDE_SKILL_DIR}", "$ARGUMENTS"];

export function lintClaudeOnlyTokens(text) {
  const findings = [];
  for (const token of CLAUDE_ONLY_TOKENS) {
    const pattern = token === "$ARGUMENTS" ? /\$ARGUMENTS(?![A-Za-z0-9_])/ : new RegExp(token.replace(/[$.{}]/g, "\\$&"));
    if (pattern.test(text)) findings.push({ token });
  }
  return findings;
}

export function lintFrontmatterKeys(keys) {
  return keys.filter((key) => !CODEX_FRONTMATTER_ALLOWLIST.has(key));
}

export function lintSkillLength(text, max = MAX_SKILL_LINES) {
  const lines = text.replace(/\n$/, "").split("\n").length;
  return lines > max ? `${lines} lines exceeds the ${max}-line skill limit` : null;
}

function parsesAsJavaScript(code) {
  // Skill examples may be ES modules; drop module syntax the script parser rejects.
  const script = code
    .replace(/^\s*import\s[^;]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*import\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^(\s*)export\s+default\s+/gm, "$1")
    .replace(/^(\s*)export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, "$1");
  for (const wrap of [(c) => c, (c) => `(async () => {\n${c}\n})`]) {
    try { new vm.Script(wrap(script)); return true; } catch { /* try next wrapper */ }
  }
  return false;
}

export function lintCodeFences(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  let open = null;
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^\s*(`{3,})\s*([A-Za-z0-9_+-]*)/.exec(lines[index]);
    if (!match) { if (open) open.body.push(lines[index]); continue; }
    if (!open) { open = { marker: match[1], lang: match[2].toLowerCase(), line: index + 1, body: [] }; continue; }
    if (match[1].length < open.marker.length || match[2]) { open.body.push(lines[index]); continue; }
    const code = open.body.join("\n");
    if (open.lang === "json") {
      try { JSON.parse(code); } catch (error) { findings.push({ line: open.line, message: `code fence at line ${open.line} is invalid JSON: ${error.message}` }); }
    } else if (["js", "javascript", "mjs", "node"].includes(open.lang) && !parsesAsJavaScript(code)) {
      findings.push({ line: open.line, message: `code fence at line ${open.line} is not parseable JavaScript` });
    }
    open = null;
  }
  if (open) findings.push({ line: open.line, message: `unclosed code fence opened at line ${open.line}` });
  return findings;
}

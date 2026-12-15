import fs from "node:fs";
import path from "node:path";

// G16: persistence hooks that run on their own when a folder or session opens.
const IGNORED_DIRS = new Set([".git", ".serena", "node_modules", "dist", "build", "coverage", ".next", "out", "tmp", "temp"]);

// JSON with // and /* */ comments and trailing commas (VS Code tasks.json).
export function parseJsonc(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") { out += text[++i] ?? ""; } else if (ch === '"') inString = false;
    } else if (ch === '"') { inString = true; out += ch; }
    else if (ch === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i += 1; out += "\n"; }
    else if (ch === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1; i += 1; }
    else out += ch;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

export function findPersistenceHooks(root) {
  const hits = [];
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const isClaude = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$/.test(rel);
    const isTasks = /(?:^|\/)\.vscode\/tasks\.json$/.test(rel);
    if (!isClaude && !isTasks) continue;
    let data;
    try { data = parseJsonc(fs.readFileSync(file, "utf8")); } catch {
      hits.push({ file: rel, kind: "unparseable", detail: "could not be parsed, so persistence hooks cannot be ruled out" });
      continue;
    }
    if (isClaude && data?.hooks && Object.hasOwn(data.hooks, "SessionStart")) {
      hits.push({ file: rel, kind: "claude-session-start", detail: "SessionStart hook runs a command whenever a Claude Code session opens" });
    }
    if (isTasks && Array.isArray(data?.tasks) && data.tasks.some((task) => task?.runOptions?.runOn === "folderOpen")) {
      hits.push({ file: rel, kind: "vscode-folder-open", detail: "task with runOn folderOpen runs when the folder is opened" });
    }
  }
  return hits;
}

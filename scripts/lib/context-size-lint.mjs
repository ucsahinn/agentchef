// Size lint for always-loaded context files and skill entry points.
// Limits are deliberate: raise them only with an ADR, never to silence a finding.
import fs from "node:fs";
import path from "node:path";

export const contextFileMaxLines = 150;
export const skillMdMaxBytes = 8 * 1024;

const lineCount = (text) => text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;

function listFiles(dir, predicate) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, predicate) : predicate(full) ? [full] : [];
  });
}

export function lintContextSizes(root) {
  const findings = [];
  const rel = (file) => path.relative(root, file).replace(/\\/g, "/");
  const contextFiles = [
    path.join(root, "templates", "codex", "AGENTS.md"),
    ...listFiles(path.join(root, "templates", "claude"), (file) => /\.md$/i.test(file) && !/\.tr\.md$/i.test(file))
  ].filter((file) => fs.existsSync(file));
  for (const file of contextFiles) {
    const lines = lineCount(fs.readFileSync(file, "utf8"));
    if (lines > contextFileMaxLines) {
      findings.push(`${rel(file)} has ${lines} lines (limit ${contextFileMaxLines}); fix: move detail into a skill reference and keep only the trigger and pointer in the always-loaded file.`);
    }
  }
  for (const file of listFiles(path.join(root, "plugins"), (candidate) => path.basename(candidate) === "SKILL.md")) {
    const bytes = fs.statSync(file).size;
    if (bytes > skillMdMaxBytes) {
      findings.push(`${rel(file)} is ${bytes} bytes (limit ${skillMdMaxBytes}); fix: move long sections into the skill's references/ directory and link them.`);
    }
  }
  return findings;
}

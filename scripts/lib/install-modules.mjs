import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// R20: install-plan modules say how they install, who owns the result, what
// they conflict with, and which root they write under, so the planner never
// has to guess from a path. The record file lists the modules a successful
// repair applied; it is written only after every step succeeded.
export const MODULE_STRATEGIES = ["copy", "merge", "link", "generate", "command", "register"];
export const MODULE_OWNERSHIP = ["agentchef", "merged", "external"];
export const MODULE_PATH_MODES = ["codex-home", "agents-home", "claude-home", "claude-json", "user-home", "none"];
export const MODULE_RECORD_FILE = ".agentchef-modules.json";

const KIND_STRATEGY = {
  "copy-file": "copy",
  "copy-directory": "copy",
  "copy-glob": "copy",
  "generate-mcp-profile": "generate",
  "write-claude-marketplace": "generate",
  "json-merge": "merge",
  "write-marketplace": "merge",
  "link-directory": "link",
  "claude-plugin-register": "register",
  "skill-install": "command",
  "git-config": "command",
  "refresh-plugin-cache": "command",
  chmod: "command"
};
const PATH_PREFIXES = [
  ["${CODEX_HOME}", "codex-home"],
  ["${AGENTS_HOME}", "agents-home"],
  ["${CLAUDE_HOME}", "claude-home"],
  ["${CLAUDE_JSON}", "claude-json"],
  ["${HOME}", "user-home"]
];

export function expectedStrategy(kind) {
  return KIND_STRATEGY[kind];
}

export function expectedPathMode(operation) {
  const destination = operation.destination || operation.destinationDir || "";
  return PATH_PREFIXES.find(([prefix]) => destination.startsWith(prefix))?.[1] ?? "none";
}

export function validateModuleFields(operation, knownIds) {
  const errors = [];
  const label = `Install module ${operation.id}`;
  if (!MODULE_STRATEGIES.includes(operation.installStrategy)) errors.push(`${label} needs installStrategy (${MODULE_STRATEGIES.join("|")})`);
  else if (KIND_STRATEGY[operation.kind] && KIND_STRATEGY[operation.kind] !== operation.installStrategy) {
    errors.push(`${label} installStrategy ${operation.installStrategy} does not match kind ${operation.kind}`);
  }
  if (!MODULE_OWNERSHIP.includes(operation.ownership)) errors.push(`${label} needs ownership (${MODULE_OWNERSHIP.join("|")})`);
  if (!MODULE_PATH_MODES.includes(operation.pathMode)) errors.push(`${label} needs pathMode (${MODULE_PATH_MODES.join("|")})`);
  else if (operation.pathMode !== expectedPathMode(operation)) errors.push(`${label} pathMode ${operation.pathMode} does not match its destination root (${expectedPathMode(operation)})`);
  if (!Array.isArray(operation.conflicts)) errors.push(`${label} needs a conflicts array`);
  else {
    for (const other of operation.conflicts) {
      if (other === operation.id) errors.push(`${label} lists itself in conflicts`);
      else if (!knownIds.has(other)) errors.push(`${label} conflicts with unknown module ${other}`);
    }
  }
  return errors;
}

export function checkRecordedModules({ recorded, manifestIds, compat = {} }) {
  const unknown = [];
  const mapped = {};
  for (const id of recorded) {
    if (manifestIds.has(id)) continue;
    if (Object.hasOwn(compat, id) && manifestIds.has(compat[id])) mapped[id] = compat[id];
    else unknown.push(id);
  }
  return { unknown, mapped };
}

export function readModuleRecord(codexHome) {
  const file = path.join(codexHome, MODULE_RECORD_FILE);
  if (!fs.existsSync(file)) return null;
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new Error(`Install module record is unreadable: ${MODULE_RECORD_FILE}`); }
  if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.modules) || parsed.modules.some((id) => typeof id !== "string")) {
    throw new Error(`Install module record has an unsupported shape: ${MODULE_RECORD_FILE}`);
  }
  return parsed.modules;
}

export function writeModuleRecord(codexHome, modules) {
  const file = path.join(codexHome, MODULE_RECORD_FILE);
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify({ schemaVersion: 1, modules: [...new Set(modules)].sort(), writtenAt: new Date().toISOString() }, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, file);
  return file;
}

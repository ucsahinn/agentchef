#!/usr/bin/env node
// Prompt-submit hook for Claude Code and Codex: scores the submitted prompt
// against the plugin's rendered routing index and, on a high-confidence
// match, writes ONE line of plain text built only from catalog identifiers
// (profile, skill, verifier, roles, spawn cap). Both CLIs add that line to the
// model's context.
//
// What it never does: block the prompt (exit code is always 0, output is never
// JSON), write to stderr, keep prompt text or matched words anywhere, start a
// process, or touch the network. Its only state is a per-session file of
// profile identifiers and counters so a profile is not hinted again until
// REHINT_AFTER_PROMPTS further prompts have passed.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { asksForWork, formatRoutingHint, isCompanionIdentifier, recommendProfiles, tokens } from "./routing-recommendation.mjs";
import { hookEnabled } from "./hook-flags.mjs";

const IDENTIFIER = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const SESSION_HASH = /^[0-9a-f]{64}$/;
const STATE_FILE = /^[0-9a-f]{64}\.(?:json|[0-9a-f-]{36}\.tmp)$/;
const STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATE_GC_THRESHOLD = 200;
const STDIN_LIMIT = 1_000_000;
const STDIN_DEADLINE_MS = 2000;
const MIN_PROMPT_CHARS = 8;
const MIN_PROMPT_TOKENS = 2;
// A long session is compacted along the way and then no longer holds the first
// hint, so the same profile may be hinted again after this many prompts.
const REHINT_AFTER_PROMPTS = 12;
// Two profiles that both reach this score are named together instead of neither.
const STRONG_SCORE = 11;
// A pasted hook error names guards, agents, and tools; it is not the task. The
// pasted line has a colon, a command, or the event name; a request that only
// mentions one ("routing hook error mesajını düzelt") has none of them.
const HOOK_ERROR_LINE = /\bhook (?:blocking )?error(?: from command)?\s*[:[]|\b(?:(?:Pre|Post)ToolUse|UserPromptSubmit|Session(?:Start|End)|(?:Subagent)?Stop)\S{0,80} hook (?:blocking )?error\s*$|\bhook \[/i;
// A prompt that starts like one of these is a synthetic turn (a tool result,
// an agent report, a system notice, a message from another session), not
// something the user typed. Claude Code wraps a peer session's message in a
// sentence before the tag, so the sentence is listed too.
const SYNTHETIC_PREFIXES = [
  "<task-notification>", "<agent-message", "<command-name>", "<local-command-stdout>",
  "<system-reminder", "[subagent hand-back]", "[system notification", "<cross-session-message",
  "another claude session sent a message"
];
// Everyday game talk ("npc ekle") does not say which engine it is about, so the
// working folder decides between the two game profiles.
const GODOT_PROFILE = "game-dev-godot";
const GENERAL_PROFILE = "bounded-feature";
const NATIVE_GAME_PROFILE = "native-game-client";
const GAME_PROFILES = { godot: GODOT_PROFILE, "native-game": NATIVE_GAME_PROFILE };
const GODOT_WORDS = /\bgodot|\bgdscript|\.(?:tscn|tres|gd)\b/i;
const NATIVE_PROJECT_FILE = /^cmakelists\.txt$|\.(?:sln|vcxproj)$/i;
// Another kind of project: what stands here says nothing about a game.
const OTHER_PROJECT_FILE = /^(?:package\.json|pyproject\.toml|go\.mod|cargo\.toml)$|\.csproj$/i;
const PROJECT_ROOT_ENTRY = /^(?:\.git|\.claude|claude\.md|agents\.md|readme(?:\.\w+)?)$/i;
// A C++ project is only a game when its folders say so.
const GAME_FOLDER = /^(?:game|gamelib|oyun|terrain|shaders?|textures?|sprites?)$|client-src$|webclient$/i;
const PROJECT_FOLDER_LIMIT = 40;
// Folders that hold unrelated projects. With a .git of their own they are one project.
const CONTAINER_FOLDER = /^(?:desktop|masaüstü|documents|belgeler|downloads|indirilenler|projects|projeler|repos)$/iu;
const COMMAND_PREFIXES = ["/", "$", "!"];

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
let stateForRun = null;

function quietExit() {
  process.exitCode = 0;
}

function readStdin() {
  return new Promise((resolve) => {
    let input = "";
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      // An open pipe keeps the process alive, so stop reading as well.
      process.stdin.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), STDIN_DEADLINE_MS);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      input += chunk;
      if (input.length > STDIN_LIMIT) { clearTimeout(timer); finish(null); }
    });
    process.stdin.on("end", () => { clearTimeout(timer); finish(input); });
    process.stdin.on("error", () => { clearTimeout(timer); finish(null); });
  });
}

function isIdentifier(value) {
  return typeof value === "string" && IDENTIFIER.test(value);
}

// The index is derived data; anything outside its exact shape means a stale or
// edited copy, and then the hook prints nothing.
function readIndex() {
  const parsed = JSON.parse(fs.readFileSync(path.join(scriptDirectory, "routing-index.json"), "utf8"));
  const keys = Object.keys(parsed).sort().join(",");
  if (keys !== "cap,pluginVersion,profiles,schemaVersion,specialists" || parsed.schemaVersion !== 1) throw new Error("index shape");
  if (!Array.isArray(parsed.specialists) || !parsed.specialists.every(isIdentifier)) throw new Error("index specialists");
  if (!/^\d+\.\d+\.\d+$/.test(parsed.pluginVersion)) throw new Error("index version");
  if (!Number.isInteger(parsed.cap) || parsed.cap < 1 || parsed.cap > 4) throw new Error("index cap");
  if (!Array.isArray(parsed.profiles) || parsed.profiles.length === 0) throw new Error("index profiles");
  for (const profile of parsed.profiles) {
    if (Object.keys(profile).sort().join(",") !== "agents,autoSkill,autoSkillMode,autoVerify,companions,id,match,verifier") throw new Error("profile shape");
    if (Object.keys(profile.companions || {}).sort().join(",") !== "agents,mcp,skills") throw new Error("profile companions");
    for (const key of ["agents", "mcp", "skills"]) {
      if (!Array.isArray(profile.companions[key]) || !profile.companions[key].every(isCompanionIdentifier)) throw new Error("profile companions");
    }
    if (!isIdentifier(profile.id) || !isIdentifier(profile.verifier) || typeof profile.autoVerify !== "boolean") throw new Error("profile ids");
    if (profile.autoSkill !== null && !isIdentifier(profile.autoSkill)) throw new Error("profile skill");
    if (!["load", "suggest"].includes(profile.autoSkillMode)) throw new Error("profile skill mode");
    if (!Array.isArray(profile.agents) || !profile.agents.every(isIdentifier)) throw new Error("profile agents");
    for (const key of ["phrases", "terms"]) {
      if (!Array.isArray(profile.match?.[key]) || !profile.match[key].every((entry) => Array.isArray(entry) && typeof entry[0] === "string" && Number.isInteger(entry[1]))) throw new Error("profile match");
    }
    if (!Array.isArray(profile.match.excludeTerms) || !profile.match.excludeTerms.every((entry) => typeof entry === "string")) throw new Error("profile exclude");
    if (!Number.isInteger(profile.match.priority)) throw new Error("profile priority");
  }
  return parsed;
}

// State lives in a per-user location and is skipped entirely when the
// directory is not plainly ours (symlink, foreign owner, group/other bits).
function stateDirectory() {
  const base = process.env.CLAUDE_PLUGIN_DATA || process.env.PLUGIN_DATA || process.env.XDG_RUNTIME_DIR || os.tmpdir();
  const directory = path.join(base, "agentchef-routing");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
  if (process.platform !== "win32") {
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) return null;
    if ((stat.mode & 0o077) !== 0) return null;
  }
  return directory;
}

function emptyState() {
  return { v: 2, prompts: 0, hinted: [], at: [], skipped: { low: 0, synthetic: 0, short: 0, dedupe: 0, agent: 0 }, errors: 0 };
}

function validState(candidate) {
  if (!candidate || candidate.v !== 2 || !Array.isArray(candidate.hinted) || !candidate.hinted.every(isIdentifier)) return null;
  const count = (value) => Number.isInteger(value) && value >= 0;
  if (!count(candidate.prompts) || !Array.isArray(candidate.at) || candidate.at.length !== candidate.hinted.length || !candidate.at.every(count)) return null;
  const skipped = candidate.skipped;
  if (!skipped || typeof skipped !== "object") return null;
  for (const key of ["low", "synthetic", "short", "dedupe", "agent"]) {
    if (!Number.isInteger(skipped[key]) || skipped[key] < 0) return null;
  }
  if (!Number.isInteger(candidate.errors) || candidate.errors < 0) return null;
  return { v: 2, prompts: candidate.prompts, hinted: [...candidate.hinted], at: [...candidate.at], skipped: { ...skipped }, errors: candidate.errors };
}

function openState(sessionId) {
  if (typeof sessionId !== "string" || !sessionId || sessionId.length > 128) return null;
  const directory = stateDirectory();
  if (!directory) return null;
  const hash = crypto.createHash("sha256").update(sessionId).digest("hex");
  if (!SESSION_HASH.test(hash)) return null;
  const file = path.join(directory, `${hash}.json`);
  let state = emptyState();
  try {
    const stat = fs.lstatSync(file);
    if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 4096) {
      state = validState(JSON.parse(fs.readFileSync(file, "utf8"))) || emptyState();
    }
  } catch {
    state = emptyState();
  }
  return { directory, file, state };
}

// Exclusive-create a temporary file, then rename it over the state file, so a
// planted symlink at the final name is never followed.
function saveState(handle) {
  if (!handle) return;
  const temporary = path.join(handle.directory, `${path.basename(handle.file, ".json")}.${crypto.randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(handle.state), { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, handle.file);
  } catch {
    try { fs.rmSync(temporary, { force: true }); } catch { /* nothing to clean */ }
  }
}

// Removes only this hook's own state files, and only old ones.
function collectGarbage(directory) {
  let names;
  try { names = fs.readdirSync(directory); } catch { return; }
  if (names.length <= STATE_GC_THRESHOLD) return;
  const cutoff = Date.now() - STATE_TTL_MS;
  for (const name of names) {
    if (!STATE_FILE.test(name)) continue;
    const file = path.join(directory, name);
    try {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && !stat.isSymbolicLink() && stat.mtimeMs < cutoff) fs.unlinkSync(file);
    } catch { /* leave it */ }
  }
}

function skipReason(input, prompt) {
  if (input.agent_id || input.agent_type) return "agent";
  const text = prompt.trimStart();
  const lower = text.toLowerCase();
  if (SYNTHETIC_PREFIXES.some((prefix) => lower.startsWith(prefix))) return "synthetic";
  if (COMMAND_PREFIXES.some((prefix) => text.startsWith(prefix))) return "synthetic";
  return null;
}

function isShort(text) {
  return text.trim().length < MIN_PROMPT_CHARS || tokens(text).length < MIN_PROMPT_TOKENS;
}

function recentlyHinted(state, id) {
  const position = state ? state.hinted.indexOf(id) : -1;
  return position >= 0 && state.prompts - state.at[position] < REHINT_AFTER_PROMPTS;
}

function rememberHint(state, id) {
  const position = state.hinted.indexOf(id);
  if (position >= 0) state.at[position] = state.prompts;
  else { state.hinted.push(id); state.at.push(state.prompts); }
}

// The hook file of each CLI passes its own --target (Codex: hooks/routing-hint.json
// with $PLUGIN_ROOT; Claude: the plugin manifest with ${CLAUDE_PLUGIN_ROOT}).
// Without the flag, AGENTCHEF_ROUTING_TARGET, then the runtime's own plugin-root
// variable decides; Claude stays the default.
export function resolveTarget(argv = process.argv.slice(2), env = process.env) {
  const flag = argv.indexOf("--target");
  const value = flag >= 0 ? argv[flag + 1] : env.AGENTCHEF_ROUTING_TARGET;
  if (value === "codex" || value === "claude") return value;
  if (env.CLAUDE_PLUGIN_ROOT) return "claude";
  if (env.PLUGIN_ROOT) return "codex";
  return "claude";
}

// "godot", "native-game", "native" (C++ or a solution file without a sign of a
// game), or null when the folder does not tell. Looks at names only: the folder,
// its parents up to the repository root, and two levels below that root. A drive
// root, the home folder, and network paths are never searched, and neither is a
// folder that only holds projects (the desktop, even with a README on it): they
// answer slowly or for the wrong project.
export function gameProjectKind(cwd, home = os.homedir()) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd) || /^[\\/]{2}/.test(cwd)) return null;
  const start = path.resolve(cwd);
  const isShared = (folder) => folder === path.dirname(folder) || path.relative(path.resolve(home), folder) === "";
  if (isShared(start)) return null;
  // A mapped network drive looks local ("Z:\game") until it is resolved.
  try { if (/^[\\/]{2}(?![?.])/.test(fs.realpathSync.native(start))) return null; } catch { return null; }
  let sawGameFolder = false;
  const inspect = (folder) => {
    let entries;
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { entries = []; }
    const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const folders = entries.filter((entry) => entry.isDirectory() && !/^\.|^node_modules$/.test(entry.name)).map((entry) => entry.name);
    return {
      hasGameFolder: folders.some((name) => GAME_FOLDER.test(name)),
      kind: files.includes("project.godot") ? "godot" : files.some((name) => NATIVE_PROJECT_FILE.test(name)) ? "native" : null,
      isOther: files.some((name) => OTHER_PROJECT_FILE.test(name)),
      isRepository: entries.some((entry) => entry.name === ".git"),
      isProject: entries.some((entry) => PROJECT_ROOT_ENTRY.test(entry.name)),
      folders: folders.map((name) => path.join(folder, name))
    };
  };
  let kind = null;
  let root = null;
  for (let folder = start, depth = 0; depth < 6 && !isShared(folder); folder = path.dirname(folder), depth += 1) {
    const found = inspect(folder);
    const isContainer = !found.isRepository && CONTAINER_FOLDER.test(path.basename(folder));
    if (isContainer && depth === 0) return null;
    if (isContainer) break;
    // A parent that is neither a repository nor a native project says nothing
    // about this folder: its "textures" may belong to a neighbour.
    if (depth === 0 || found.isRepository || found.kind === "native") sawGameFolder ||= found.hasGameFolder;
    if (found.kind === "godot" && kind === null) return "godot";
    kind ??= found.kind;
    if (depth === 0 && kind === null && found.isOther) return null;
    if (found.isRepository || (depth === 0 && found.isProject)) root = found;
    if (found.isRepository) break;
  }
  let level = root && root.folders.length <= PROJECT_FOLDER_LIMIT ? root.folders : [];
  for (let depth = 0; depth < 2 && !(kind && sawGameFolder); depth += 1) {
    const inspected = level.slice(0, PROJECT_FOLDER_LIMIT).map(inspect);
    // A README or .claude next to separate repositories does not make them one project.
    if (depth === 0 && !root?.isRepository && inspected.some((entry) => entry.isRepository)) break;
    sawGameFolder ||= inspected.some((entry) => entry.hasGameFolder);
    const kinds = new Set(inspected.map((entry) => entry.kind).filter(Boolean));
    if (kind === null && kinds.size > 1) return null;
    kind ??= [...kinds][0] ?? null;
    if (kind === "godot") return kind;
    level = inspected.flatMap((entry) => entry.folders);
  }
  return kind === "native" && sawGameFolder ? "native-game" : kind;
}

// Companions are the user's own skills and agents, so another machine may not
// have them: a first step that names a missing skill only wastes a turn. Looks
// at the standard folders, names only. A plugin skill ("plugin:skill") and the
// skills built into Claude Code have no such folder and are kept.
const BUILT_IN_SKILLS = new Set(["simplify"]);
export function companionInstalled(kind, name, { target = "claude", cwd = null, home = os.homedir(), env = process.env } = {}) {
  const claude = target === "claude";
  if (name.includes(":") || (claude && kind === "skills" && BUILT_IN_SKILLS.has(name))) return true;
  const roots = claude
    ? [env.CLAUDE_CONFIG_DIR || path.join(home, ".claude")]
    : [env.AGENTS_HOME || path.join(home, ".agents"), env.CODEX_HOME || path.join(home, ".codex")];
  if (typeof cwd === "string" && path.isAbsolute(cwd) && !/^[\\/]{2}/.test(cwd)) roots.push(...(claude ? [".claude"] : [".agents", ".codex"]).map((folder) => path.join(cwd, folder)));
  // Codex keeps an agent as a TOML file whose name uses underscores.
  const agentFile = claude ? `${name}.md` : `${name.replace(/-/g, "_")}.toml`;
  const entry = kind === "agents" ? agentFile : path.join(name, "SKILL.md");
  return roots.some((root) => fs.existsSync(path.join(root, kind, entry)));
}

// Pure decision: the line to print, or null, plus the counter to bump. The
// caller passes `installed`, which says whether a companion exists here, and `projectKind`, which is asked only for game talk that names no
// engine and for a general feature request ("ejderha markası ekle"), where the
// folder says whether the feature belongs to a game.
// "bineklerin hızını ayarla" names no known subject: inside a game folder the
// folder does. Messages that only say "go on, finish everything" stay silent.
const GO_ON = /^(?:(?:devam|hepsi|hersey|bit|tamam|yap|hallet|eksik|kalan|yayin|guncelle|topar)[a-z]*|(?:isler|bun|oturum)[a-z]*|her|sey|tum|butun|is|isi|bana|sen|ben|biz|ve|de|da|bi|bir|o|bu|su|simdi|sonra|artik|falan|ver|et|ol|olsun|kanka|lutfen|evet)$/;
const FOLDER_WORDS = 3;
// A menu or panel inside a game project is the game's own interface, unless the
// message speaks of the web.
const INTERFACE_PROFILE = "frontend-ui";
const WEB_WORDS = /(?<![a-z])(?:web|html|css|react|next\.?js|tailwind|site|landing|browser|tarayıcı|tarayici|component|frontend|dom)(?![a-z])|(?<![a-z])(?:site|web)(?:si|sin|ye|de|nin|yi)/i;
const FOLDER_RIVAL = 6;
function gameFromFolder(text, top, index, projectKind) {
  if (isShort(text) || top?.quiet || (top && (top.confidence === "high" || top.score >= FOLDER_RIVAL))) return null;
  if (tokens(text).filter((word) => !GO_ON.test(word)).length < FOLDER_WORDS || !asksForWork(text)) return null;
  const wanted = GAME_PROFILES[projectKind()];
  const profile = wanted && index.profiles.find((entry) => entry.id === wanted);
  return profile ? { profile, confidence: "high", score: 0 } : null;
}

export function decide(input, index, state, { target = "claude", projectKind = () => null, installed = () => true } = {}) {
  if (!input || typeof input !== "object") return { line: null, skipped: null };
  if (input.hook_event_name !== "UserPromptSubmit" || typeof input.prompt !== "string") return { line: null, skipped: null };
  const reason = skipReason(input, input.prompt);
  if (reason) return { line: null, skipped: reason };
  const text = input.prompt.split(/\r?\n/).filter((line) => !HOOK_ERROR_LINE.test(line)).join("\n");
  let [top, second] = recommendProfiles(index.profiles, text, 2);
  const folderGame = gameFromFolder(text, top, index, projectKind);
  if (folderGame) [top, second] = [folderGame, undefined];
  const tied = Boolean(top && second) && !top.quiet && top.confidence !== "high" && top.score >= STRONG_SCORE && second.score >= STRONG_SCORE;
  // A short prompt still counts when it names the work ("PR aç"); "devam" does not.
  if (!top || (top.confidence !== "high" && !tied)) return { line: null, skipped: isShort(text) ? "short" : "low" };
  let alternative = tied ? second.profile.id : null;
  if (top.profile.id === GODOT_PROFILE && !GODOT_WORDS.test(text)) {
    const native = index.profiles.find((entry) => entry.id === NATIVE_GAME_PROFILE);
    const kind = projectKind();
    if (native && (kind === "native" || kind === "native-game")) {
      top = { ...top, profile: native };
      if (alternative === NATIVE_GAME_PROFILE) alternative = null;
    } else if (native && kind !== "godot") alternative ??= NATIVE_GAME_PROFILE;
  } else if (top.profile.id === GENERAL_PROFILE || (top.profile.id === INTERFACE_PROFILE && !WEB_WORDS.test(text))) {
    const wanted = GAME_PROFILES[projectKind()];
    const game = wanted && index.profiles.find((entry) => entry.id === wanted);
    if (game) {
      top = { ...top, profile: game };
      if (alternative === wanted) alternative = null;
    }
  }
  if (recentlyHinted(state, top.profile.id)) return { line: null, skipped: "dedupe" };
  const profile = top.profile;
  const line = formatRoutingHint({
    id: profile.id,
    confidence: top.confidence,
    autoSkill: profile.autoSkill,
    autoSkillMode: profile.autoSkillMode,
    verifier: profile.verifier,
    autoVerify: profile.autoVerify,
    agents: profile.agents,
    companions: {
      ...profile.companions,
      skills: (profile.companions?.skills || []).filter((name) => installed("skills", name)),
      agents: (profile.companions?.agents || []).filter((name) => installed("agents", name))
    },
    alternative
  }, { version: index.pluginVersion, cap: index.cap, target });
  if (/^[\[{]/.test(line)) return { line: null, skipped: "low" };
  return { line, skipped: null, profileId: profile.id };
}

async function main() {
  process.exitCode = 0;
  if (String(process.env.AGENTCHEF_ROUTING_HINT || "").toLowerCase() === "off") return;
  if (!hookEnabled("routing-hint")) return;
  const raw = await readStdin();
  if (raw === null) return;
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  let index;
  try { index = readIndex(); } catch { return; }
  let handle = null;
  try { handle = openState(input?.session_id); } catch { handle = null; }
  stateForRun = handle;
  let outcome;
  try {
    const target = resolveTarget();
    outcome = decide(input, index, handle?.state ?? null, {
      target,
      projectKind: () => gameProjectKind(input?.cwd),
      installed: (kind, name) => companionInstalled(kind, name, { target, cwd: input?.cwd })
    });
  } catch {
    if (handle) { handle.state.errors += 1; saveState(handle); }
    return;
  }
  if (handle) {
    if (outcome.skipped) handle.state.skipped[outcome.skipped] += 1;
    if (outcome.skipped !== "synthetic" && outcome.skipped !== "agent") handle.state.prompts += 1;
    if (outcome.profileId) rememberHint(handle.state, outcome.profileId);
    saveState(handle);
    collectGarbage(handle.directory);
  }
  if (outcome.line) process.stdout.write(`${outcome.line}\n`);
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) {
  process.on("uncaughtException", quietExit);
  process.on("unhandledRejection", quietExit);
  main().catch(quietExit);
}

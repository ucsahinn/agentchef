import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { companionInstalled, decide, gameProjectKind, resolveTarget } from "../../plugins/agentchef/scripts/routing-hint.mjs";
import { ROUTING_HINT_MAX_LENGTH, formatRoutingHint } from "../../plugins/agentchef/scripts/routing-recommendation.mjs";
import { spawnAdvice as guard } from "../../plugins/agentchef/scripts/agent-spawn-guard.mjs";
import { tempDir } from "./fixtures/temp-dir.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "plugins", "agentchef", "scripts", "routing-hint.mjs");
const index = JSON.parse(fs.readFileSync(path.join(root, "plugins", "agentchef", "scripts", "routing-index.json"), "utf8"));
const source = fs.readFileSync(script, "utf8");

const prompt = (text, extra = {}) => ({ hook_event_name: "UserPromptSubmit", session_id: "s-1", prompt: text, ...extra });

function run(stdin, env = {}) {
  const stateHome = tempDir("agentchef-hint-test-");
  const result = spawnSync(process.execPath, [script], { input: stdin, encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_DATA: stateHome, ...env } });
  return { ...result, stateHome };
}

test("a high-confidence prompt yields exactly one identifier-only line; the rest yield nothing", () => {
  const hit = decide(prompt("yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap"), index, null);
  assert.match(hit.line, /^AgentChef route \d+\.\d+\.\d+: release-or-publish \(high\) \| İLK ADIM: Skill aracıyla agentchef:shipping-and-launch yükle \| also: git-hygiene, open-pr \| verifier: agentchef:release-verifier \(required\) \| Agent: agentchef:release-verifier, agentchef:test-verifier \(küçük iş değilse kullan\) \| auto-spawn cap: 4 \| uymuyorsa nedenini tek satırda yaz ve geç$/);
  assert.ok(hit.line.length <= ROUTING_HINT_MAX_LENGTH);
  assert.equal(decide(prompt("devam"), index, null).skipped, "short");
  assert.equal(decide(prompt("/agentchef:fetch"), index, null).skipped, "synthetic");
  assert.equal(decide(prompt("<task-notification> done </task-notification>"), index, null).skipped, "synthetic");
  assert.equal(decide(prompt("[Subagent hand-back] Outcome: done"), index, null).skipped, "synthetic");
  // Claude Code delivers a peer session's message behind a sentence, not the tag itself;
  // the text inside would otherwise score high and mis-route the turn.
  assert.equal(decide(prompt("Another Claude session sent a message:\n<cross-session-message from=\"x\">deploy and publish the GitHub release</cross-session-message>"), index, null).skipped, "synthetic");
  assert.equal(decide(prompt("<cross-session-message from=\"x\">deploy and publish the GitHub release</cross-session-message>"), index, null).skipped, "synthetic");
  assert.equal(decide(prompt("merhaba nasılsın bugün"), index, null).skipped, "low");
  assert.equal(decide(prompt("review this PR", { agent_type: "agentchef:qa-coordinator" }), index, null).skipped, "agent");
  assert.equal(decide({ hook_event_name: "SessionStartX", prompt: "deploy" }, index, null).line, null);
  assert.equal(decide({ hook_event_name: "UserPromptSubmit", prompt: 42 }, index, null).line, null);
});

test("a profile is not repeated while its hint is recent, and returns after twelve prompts", () => {
  const state = (prompts) => ({ v: 2, prompts, hinted: ["release-or-publish"], at: [1], skipped: { low: 0, synthetic: 0, short: 0, dedupe: 0, agent: 0 }, errors: 0 });
  assert.equal(decide(prompt("deploy and publish the GitHub release"), index, state(2)).skipped, "dedupe");
  assert.equal(decide(prompt("deploy and publish the GitHub release"), index, state(12)).skipped, "dedupe");
  assert.equal(decide(prompt("deploy and publish the GitHub release"), index, state(14)).profileId, "release-or-publish");
  assert.equal(decide(prompt("deploy and publish the GitHub release"), index, null).profileId, "release-or-publish");
});

test("short everyday requests are routed, short chat is not", () => {
  assert.equal(decide(prompt("PR aç"), index, null).profileId, "commit-and-push");
  // An everyday commit must not pull in the required release verifier.
  const commit = decide(prompt("commit at"), index, null);
  assert.equal(commit.profileId, "commit-and-push");
  assert.doesNotMatch(commit.line, /required/);
  assert.equal(decide(prompt("deploy et"), index, null).profileId, "release-or-publish");
  for (const chat of ["devam", "tamam", "bittimi", "evet yap", "noldu yani"]) assert.equal(decide(prompt(chat), index, null).line, null, chat);
});

test("pasted hook error text does not route the turn", () => {
  const pasted = "PreToolUse:Agent hook error: deploy and publish the GitHub release, security review";
  assert.equal(decide(prompt(pasted), index, null).line, null);
  const bracketed = "UserPromptSubmit hook [powershell -NoProfile -File hook.ps1] timed out";
  assert.equal(decide(prompt(bracketed), index, null).line, null);
  assert.equal(decide(prompt(`${pasted}\nGodot projesinde gdscript hatasını düzelt`), index, null).profileId, "game-dev-godot");
});

test("two strong candidates are both named instead of staying silent", () => {
  const profile = (id, weight) => ({ ...index.profiles.find((entry) => entry.id === "code-review"), id, match: { ...index.profiles.find((entry) => entry.id === "code-review").match, phrases: [["ortak kelime", weight]], terms: [], excludeTerms: [] } });
  const tied = { ...index, profiles: [profile("code-review", 14), profile("docs-and-adrs", 13)] };
  assert.match(decide(prompt("ortak kelime geçen istek"), tied, null).line, /^AgentChef route [^|]+: code-review \(medium\) .*\| ikinci aday: docs-and-adrs \|/);
});

test("a feature request takes the game route only inside a game project", () => {
  const route = (text, kind) => decide(prompt(text), index, null, { projectKind: () => kind }).profileId;
  const feature = "ejderha markası da ekle";
  assert.equal(route(feature, null), "bounded-feature");
  assert.equal(route(feature, "godot"), "game-dev-godot");
  assert.equal(route(feature, "native-game"), "native-game-client");
  assert.equal(route(feature, "native"), "bounded-feature", "a C++ project is not a game by itself");
  // A named engine wins over the folder, and other work never asks for it.
  assert.equal(route("Godot sahnesine yeni düşman ekle", "native"), "game-dev-godot");
  decide(prompt("commit at"), index, null, { projectKind: () => assert.fail("folder was searched") });
});

test("in a game folder, plain work without a subject takes the game route", () => {
  const route = (text, kind) => decide(prompt(text), index, null, { projectKind: () => kind }).profileId ?? null;
  for (const text of ["düşmanların hızını yarıya düşür", "kapıyı büyüt ve yerini değiştir"]) {
    assert.equal(route(text, "godot"), "game-dev-godot", text);
    assert.equal(route(text, "native-game"), "native-game-client", text);
    assert.equal(route(text, null), null, text);
  }
  assert.equal(route("menü ekranındaki butonları büyüt", "godot"), "game-dev-godot");
  assert.equal(route("menü ekranındaki butonları büyüt", null), "frontend-ui");
  assert.equal(route("web sitesinin menü ekranındaki butonları büyüt", "godot"), "frontend-ui");
  for (const text of ["çok güzel olmuş eline sağlık", "commit at"]) assert.notEqual(route(text, "godot"), "game-dev-godot", text);
});

test("the project kind comes from file names near the folder, never from shared folders", () => {
  const base = tempDir("agentchef-kind-");
  const file = (...parts) => { const target = path.join(base, ...parts); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, ""); };
  file("g", "project.godot"); file("g", "scenes", "main.tscn");
  file("n", "server", "CMakeLists.txt"); file("n", "web", "index.html");
  file("w", "package.json");
  file("mmo", ".git", "HEAD"); file("mmo", "server-src", "CMakeLists.txt"); file("mmo", "upstream", "x-client-src", "main.cpp");
  file("tool", ".git", "HEAD"); file("tool", "src", "Tool.sln");
  file("mono", ".git", "HEAD"); file("mono", "package.json"); file("mono", "apps", "game", "project.godot");
  file("godot-web", "package.json"); file("godot-web", "project.godot");
  file("desk", "game", "project.godot"); file("desk", "notes", "a.txt");
  file("shelf", "README.md"); file("shelf", "game", ".git", "HEAD"); file("shelf", "game", "project.godot"); file("shelf", "site", "index.html");
  file("Desktop", "README.md"); file("Desktop", "game", "project.godot"); file("Desktop", "stray.sln"); file("Desktop", "notes", "a.txt");
  file("repos", ".git", "HEAD"); file("repos", "game", "project.godot");
  file("area", "textures", "a.txt"); file("area", "tool", "CMakeLists.txt");
  file("engine", "engine.sln"); file("engine", "textures", "a.txt"); file("engine", "code", "CMakeLists.txt");
  const kind = (...parts) => gameProjectKind(path.join(base, ...parts), base);
  assert.equal(kind("g"), "godot");
  assert.equal(kind("g", "scenes"), "godot");
  assert.equal(kind("n", "server"), "native");
  assert.equal(kind("n"), null, "without a project marker nothing below is searched");
  assert.equal(kind("w"), null);
  assert.equal(kind("mmo"), "native-game");
  assert.equal(kind("mmo", "server-src"), "native-game");
  assert.equal(kind("tool"), "native");
  assert.equal(kind("mono"), null, "a web monorepo with one game in it");
  assert.equal(kind("mono", "apps", "game"), "godot");
  assert.equal(kind("godot-web"), "godot", "the folder's own engine file wins");
  assert.equal(kind("desk"), null, "a folder that only holds projects");
  assert.equal(kind("shelf"), null, "a README next to separate repositories");
  assert.equal(kind("shelf", "site"), null);
  assert.equal(kind("shelf", "game"), "godot");
  assert.equal(kind("Desktop"), null, "a README on the desktop does not make it a project");
  assert.equal(kind("Desktop", "notes"), null, "a stray file on the desktop says nothing about a folder on it");
  assert.equal(kind("repos"), "godot", "with its own .git the name does not matter");
  assert.equal(kind("area", "tool"), "native", "a neighbour's textures folder does not make a tool a game");
  assert.equal(kind("engine", "code"), "native-game", "a native parent belongs to the same project");
  assert.equal(kind("missing"), null);
  assert.equal(kind(), null, "the home folder is not searched");
  assert.equal(gameProjectKind(path.parse(base).root, base), null);
  for (const odd of [undefined, "", "relative", "//server/share", "\\\\server\\share"]) assert.equal(gameProjectKind(odd, base), null);
  fs.rmSync(base, { recursive: true, force: true });
});

test("every profile's hint fits the line limit for both runtimes, with and without a second candidate", () => {
  const longest = index.profiles.map((entry) => entry.id).sort((a, b) => b.length - a.length)[0];
  for (const entry of index.profiles) for (const target of ["claude", "codex"]) for (const alternative of [undefined, longest]) {
    const line = formatRoutingHint({ ...entry, confidence: "medium", alternative }, { version: "10.10.10", cap: 2, target });
    assert.ok(line.length <= ROUTING_HINT_MAX_LENGTH, entry.id);
  }
});

test("an explicit-only auto-skill is suggested, never loaded", () => {
  const hit = decide(prompt("gpt pro raporu geldi, raporu doğrula"), index, null);
  assert.match(hit.line, /\| suggest skill: agentchef:gptpro-handoff \|.*verifier: agentchef:test-verifier \(suggested\)/);
});

test("the process never blocks a prompt: exit 0 and empty stderr on every path", () => {
  const good = run(JSON.stringify(prompt("yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap")));
  assert.equal(good.status, 0);
  assert.equal(good.stderr, "");
  assert.match(good.stdout, /^AgentChef route .*\n$/);
  assert.ok(!good.stdout.startsWith("{") && !good.stdout.startsWith("["));
  for (const bad of ["not json", "", JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: "x".repeat(10) }), JSON.stringify(prompt("tamam"))]) {
    const result = run(bad);
    assert.equal(result.status, 0, bad.slice(0, 20));
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  }
  const off = run(JSON.stringify(prompt("yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap")), { AGENTCHEF_ROUTING_HINT: "off" });
  assert.deepEqual([off.status, off.stdout, off.stderr], [0, "", ""]);
});

test("state holds identifiers and counters only; the second run of a session is deduplicated", () => {
  const stateHome = tempDir("agentchef-hint-state-");
  const env = { ...process.env, CLAUDE_PLUGIN_DATA: stateHome };
  const text = "yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap";
  const first = spawnSync(process.execPath, [script], { input: JSON.stringify(prompt(text, { session_id: "session-abc" })), encoding: "utf8", env });
  const second = spawnSync(process.execPath, [script], { input: JSON.stringify(prompt(text, { session_id: "session-abc" })), encoding: "utf8", env });
  assert.match(first.stdout, /release-or-publish/);
  assert.equal(second.stdout, "");
  const files = fs.readdirSync(path.join(stateHome, "agentchef-routing"));
  assert.equal(files.length, 1);
  assert.match(files[0], /^[0-9a-f]{64}\.json$/);
  const saved = fs.readFileSync(path.join(stateHome, "agentchef-routing", files[0]), "utf8");
  assert.deepEqual(JSON.parse(saved).hinted, ["release-or-publish"]);
  // Catalog identifiers may share a word with the prompt ("release"); every other prompt word must be absent.
  const identifierText = JSON.parse(saved).hinted.join(" ");
  for (const token of text.split(/\s+/)) {
    if (!identifierText.includes(token.toLowerCase())) assert.ok(!saved.includes(token), `state leaks ${token}`);
  }
  assert.ok(!saved.includes("matchedTerms"));
});

test("prompt text with credential shapes never reaches stdout or state", () => {
  const stateHome = tempDir("agentchef-hint-leak-");
  const secretish = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
  const text = `deploy the release with token ${secretish} and password=hunter2hunter2`;
  const result = spawnSync(process.execPath, [script], { input: JSON.stringify(prompt(text, { session_id: "leak" })), encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_DATA: stateHome } });
  const all = `${result.stdout}${result.stderr}${fs.readdirSync(path.join(stateHome, "agentchef-routing")).map((name) => fs.readFileSync(path.join(stateHome, "agentchef-routing", name), "utf8")).join("")}`;
  assert.ok(!all.includes(secretish));
  assert.ok(!all.includes("hunter2"));
  assert.ok(!all.includes("password"));
});

test("a missing or corrupt index, or a throwing decision, still ends with exit 0 and no output", () => {
  // The hook reads the index next to itself, so a scratch copy of the hook and
  // its engine gets a broken index.
  const copy = tempDir("agentchef-hint-copy-");
  fs.copyFileSync(script, path.join(copy, "routing-hint.mjs"));
  fs.copyFileSync(path.join(root, "plugins", "agentchef", "scripts", "routing-recommendation.mjs"), path.join(copy, "routing-recommendation.mjs"));
  fs.copyFileSync(path.join(root, "plugins", "agentchef", "scripts", "hook-flags.mjs"), path.join(copy, "hook-flags.mjs"));
  const input = JSON.stringify(prompt("yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap"));
  const runCopy = () => spawnSync(process.execPath, [path.join(copy, "routing-hint.mjs")], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_DATA: copy } });
  assert.deepEqual([runCopy().status, runCopy().stdout, runCopy().stderr], [0, "", ""], "missing index");
  fs.writeFileSync(path.join(copy, "routing-index.json"), "{ not json");
  assert.deepEqual([runCopy().status, runCopy().stdout, runCopy().stderr], [0, "", ""], "corrupt index");
  const bad = { ...index, profiles: index.profiles.map((profile) => ({ ...profile, agents: ["ok; rm -rf"] })) };
  fs.writeFileSync(path.join(copy, "routing-index.json"), JSON.stringify(bad));
  assert.deepEqual([runCopy().status, runCopy().stdout, runCopy().stderr], [0, "", ""], "index with an invalid identifier");
  // An engine that throws inside decide() is swallowed too, and counted.
  fs.writeFileSync(path.join(copy, "routing-index.json"), JSON.stringify(index));
  assert.notEqual(runCopy().stdout, "", "the copy works with the real index");
  const errors = () => fs.readdirSync(copy, { recursive: true }).map(String).filter((name) => name.endsWith(".json") && name !== "routing-index.json")
    .reduce((sum, name) => sum + (JSON.parse(fs.readFileSync(path.join(copy, name), "utf8")).errors ?? 0), 0);
  assert.equal(errors(), 0);
  fs.writeFileSync(path.join(copy, "routing-recommendation.mjs"), [
    'export const recommendProfiles = () => { throw new Error("boom"); };',
    'export const formatRoutingHint = () => "";',
    "export const asksForWork = () => false;",
    "export const isCompanionIdentifier = () => true;",
    "export const tokens = (text) => text.split(' ');"
  ].join("\n"));
  const thrown = runCopy();
  assert.deepEqual([thrown.status, thrown.stdout, thrown.stderr], [0, "", ""], "throwing decision");
  assert.equal(errors(), 1, "the error is counted in the state file");
});

test("a host that never closes stdin does not keep the hook alive", async () => {
  const child = spawn(process.execPath, [script], { stdio: ["pipe", "ignore", "ignore"] });
  const guard = setTimeout(() => child.kill(), 15_000);
  child.stdin.write("{");
  const [code, signal] = await once(child, "exit");
  clearTimeout(guard);
  assert.deepEqual([code, signal], [0, null]);
});

test("long pasted lines do not slow the hook down", () => {
  const started = performance.now();
  for (const line of ["Stop".repeat(50_000), "hook [".repeat(40_000), "PreToolUse:x".repeat(20_000), `Stop${"x".repeat(200_000)} hook error`]) decide(prompt(`login formundaki hatayı düzelt\n${line}`), index, null);
  assert.ok(performance.now() - started < 5_000, "each line is read in linear time");
});

test("the corpus stays quiet and right at the hook itself, not only in the matcher", () => {
  const corpus = JSON.parse(fs.readFileSync(path.join(root, "evals", "routing-corpus.json"), "utf8"));
  const lineOf = (text) => decide(prompt(text), index, null).line;
  const spoken = corpus.negatives.map((entry) => (Array.isArray(entry) ? entry[0] : entry)).filter((text) => lineOf(text) !== null);
  assert.deepEqual(spoken, [], "a prompt without a task gets no line");
  const wrong = corpus.cases.filter(([text, expected, accepted = []]) => {
    const line = lineOf(text);
    return line !== null && ![expected, ...accepted].some((id) => line.includes(id));
  }).map(([text]) => lineOf(text));
  assert.deepEqual(wrong.filter((line) => line.includes("(high)")), [], "a confident line names the expected profile");
  assert.ok(wrong.length <= 2, `a tied line names two candidates and may miss rarely:\n${wrong.join("\n")}`);
});

test("the hook source stays inert: fixed imports, no process or network access, no blocking exit", () => {
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]).sort();
  assert.deepEqual(imports, ["./hook-flags.mjs", "./routing-recommendation.mjs", "node:crypto", "node:fs", "node:os", "node:path", "node:url"]);
  for (const forbidden of ["child_process", "node:http", "node:https", "node:net", "node:dns", "node:tls", "worker_threads", "fetch(", "exitCode = 2", "exit(2)", "transcript_path", "console.error", "process.stderr", "import("]) {
    assert.ok(!source.includes(forbidden), `hook source contains ${forbidden}`);
  }
});

test("the hint target follows --target, then AGENTCHEF_ROUTING_TARGET, then the runtime's plugin-root variable", () => {
  assert.equal(resolveTarget(["--target", "codex"], { CLAUDE_PLUGIN_ROOT: "x" }), "codex");
  assert.equal(resolveTarget([], { AGENTCHEF_ROUTING_TARGET: "codex" }), "codex");
  assert.equal(resolveTarget([], { PLUGIN_ROOT: "x" }), "codex");
  assert.equal(resolveTarget([], { CLAUDE_PLUGIN_ROOT: "x", PLUGIN_ROOT: "y" }), "claude");
  assert.equal(resolveTarget([], {}), "claude");
  const text = "yayına al: sürüm çıkar, etiket oluştur ve GitHub release yap";
  assert.match(decide(prompt(text), index, null, { target: "codex" }).line, /\| load skill: shipping-and-launch \|.*\| agents: release_verifier, test_verifier \|/);
  const codexHook = JSON.parse(fs.readFileSync(path.join(root, "plugins", "agentchef", "hooks", "routing-hint.json"), "utf8")).hooks.UserPromptSubmit[0].hooks[0];
  assert.match(codexHook.command, /\$PLUGIN_ROOT\/scripts\/routing-hint\.mjs" --target codex$/);
  assert.match(codexHook.commandWindows, /\$env:PLUGIN_ROOT.*--target codex/);
  const claudeHook = JSON.parse(fs.readFileSync(path.join(root, "plugins", "agentchef", ".claude-plugin", "plugin.json"), "utf8")).hooks.UserPromptSubmit[0].hooks[0];
  assert.deepEqual(claudeHook.args, ["${CLAUDE_PLUGIN_ROOT}/scripts/routing-hint.mjs", "--target", "claude"]);
  const run = spawnSync(process.execPath, [script, "--target", "codex"], { input: JSON.stringify(prompt(text, { session_id: "codex-target" })), encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_DATA: tempDir("agentchef-hint-target-") } });
  assert.match(run.stdout, /agents: release_verifier, test_verifier/);
});

test("domain profiles route Godot, video, YouTube, reverse engineering, Beyin, and research prompts in Turkish and English", () => {
  const cases = [
    ["Godot projesinde oyuncu zıplaması bozuk, gdscript düzelt", "game-dev-godot", /Skill aracıyla agentchef:godot-patterns yükle.*Agent: oyun-gelistirici/],
    ["fix the jump in my Godot 4 project scene", "game-dev-godot", /oyun-gelistirici/],
    ["videoyu türkçe kurgu yap ve ffmpeg ile render al", "video-edit-render", /Skill aracıyla yt-turkce-kurgu yükle.*Agent: video-kurgucu, kare-dogrulayici/],
    ["youtube seo için başlık ve thumbnail öner", "youtube-channel", /Skill aracıyla yt-plan yükle/],
    ["bu apk dosyasını decompile et, tersine mühendislik yap", "reverse-engineering", /Skill aracıyla reverse-engineer-anything yükle.*MCP: rea, reva/],
    ["reverse engineer this binary with ghidra", "reverse-engineering", /reverse-engineer-anything/],
    ["beyin hafıza vault bozuk, kontrol et", "beyin-memory", /Skill aracıyla beyin-doktor yükle/],
    ["detaylı araştır ve kaynaklarla araştırma raporu yaz", "evidence-backed-research", /Skill aracıyla agentchef:evidence-research yükle \| also: anthropic-skills:deep-research/]
  ];
  for (const [text, id, shape] of cases) {
    const hit = decide(prompt(text), index, null);
    assert.equal(hit.profileId, id, text);
    assert.match(hit.line, shape, text);
    assert.ok(hit.line.length <= ROUTING_HINT_MAX_LENGTH);
    // Codex gets the same specialists under its own underscore names, and only when installed.
    const codex = (options) => decide(prompt(text), index, null, { target: "codex", ...options }).line;
    assert.doesNotMatch(codex(), /oyun-gelistirici|kare-dogrulayici|video-kurgucu/);
    if (/oyun-gelistirici|kare-dogrulayici/.test(hit.line)) assert.match(codex(), /agents: (?:oyun_gelistirici|(?:video_kurgucu, )?kare_dogrulayici)/);
    assert.doesNotMatch(codex({ installed: () => false }), /oyun_gelistirici|kare_dogrulayici|video_kurgucu/);
  }
  assert.notEqual(decide(prompt("beyin takim ile takım koşusu başlat"), index, null).profileId, "beyin-memory");
});

test("the spawn guard reads its specialist list from the plugin's own routing index", () => {
  assert.ok(Array.isArray(index.specialists) && index.specialists.includes("code_mapper"));
  const guardSource = fs.readFileSync(path.join(root, "plugins", "agentchef", "scripts", "agent-spawn-guard.mjs"), "utf8");
  assert.doesNotMatch(guardSource, /"catalog"|agents.json|repositoryRoot/, "the guard must not read the repository catalog");
  // A scratch copy with only the plugin's scripts directory (as in the installed cache) still nudges.
  const copy = tempDir("agentchef-guard-copy-");
  for (const name of ["agent-spawn-guard.mjs", "hook-flags.mjs", "routing-recommendation.mjs", "routing-index.json"]) fs.copyFileSync(path.join(root, "plugins", "agentchef", "scripts", name), path.join(copy, name));
  const call = (text, type = "general-purpose") => spawnSync(process.execPath, [path.join(copy, "agent-spawn-guard.mjs")], { input: JSON.stringify({ tool_name: "Agent", tool_input: { subagent_type: type, prompt: text } }), encoding: "utf8" });
  const godot = call("Godot projesinde gdscript hatasını düzelt");
  const advice = (result) => JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(godot.status, 0, "the spawn proceeds");
  assert.equal(godot.stderr, "");
  assert.deepEqual(Object.keys(advice(godot)), ["hookEventName", "additionalContext"], "advice carries no permission decision");
  assert.match(advice(godot).additionalContext, /this kind of work oyun-gelistirici /);
  const search = call("find where the config parser is defined");
  assert.match(advice(search).additionalContext, /this kind of work Explore/);
  for (const quiet of [call("anything", "Explore"), call("write a short poem about rain")]) assert.deepEqual([quiet.status, quiet.stdout], [0, ""]);
});

test("the spawn guard fails open, logs each distinct cause once, and falls back to the OS temp directory", () => {
  const data = tempDir("agentchef-guard-log-");
  const input = { tool_name: "Agent", tool_input: { subagent_type: "general-purpose", prompt: "do it" } };
  const first = { routing: { profiles: [] }, dataDirectory: data, quiet: true };
  assert.equal(guard(input, first), null);
  assert.match(first.failOpenNotice, /failed open: routing index has no specialist list/);
  const again = { routing: { profiles: [] }, dataDirectory: data, quiet: true };
  assert.equal(guard(input, again), null);
  assert.equal(again.failOpenNotice, undefined, "the same cause is not repeated");
  const other = { routing: { profiles: [], specialists: ["code_mapper"] }, recommendProfiles: () => { throw new Error("scorer broke"); }, dataDirectory: data, quiet: true };
  assert.equal(guard(input, other), null);
  assert.match(other.failOpenNotice, /scorer broke/, "a new cause is recorded");
  const log = fs.readFileSync(path.join(data, "agentchef-routing", "spawn-guard-fail-open.log"), "utf8");
  assert.equal(log.split("\n").filter(Boolean).length, 2);
  assert.ok(!log.includes("do it"));
  // Installed copy without routing-index.json and without CLAUDE_PLUGIN_DATA: exit 0, one stderr line, OS temp log.
  const copy = tempDir("agentchef-guard-noindex-");
  for (const name of ["agent-spawn-guard.mjs", "hook-flags.mjs", "routing-recommendation.mjs"]) fs.copyFileSync(path.join(root, "plugins", "agentchef", "scripts", name), path.join(copy, name));
  const tmp = tempDir("agentchef-guard-tmp-");
  const env = { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp }; delete env.CLAUDE_PLUGIN_DATA; delete env.PLUGIN_DATA;
  const run = spawnSync(process.execPath, [path.join(copy, "agent-spawn-guard.mjs")], { input: JSON.stringify(input), encoding: "utf8", env });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /^agentchef spawn guard failed open: /);
  assert.ok(fs.existsSync(path.join(tmp, "agentchef-routing", "spawn-guard-fail-open.log")));
});
test("beyin-memory needs a second signal and never takes team-run, board, capacity, or memory-leak prompts", () => {
  for (const text of ["beyin takim kosusu baslat", "beyin takımı başlat", "beyin pano göster", "beyin kapasite -Json", "memory leak hafiza sizintisi var", "beyin ile ilgili bir şey sor", "beyin team run status", "beyin board list", "beyin capacity check"]) {
    assert.notEqual(decide(prompt(text), index, null).profileId, "beyin-memory", text);
  }
  assert.equal(decide(prompt("beyin hafıza vault bozuk, kontrol et"), index, null).profileId, "beyin-memory");
  assert.equal(decide(prompt("run beyin doktor on the vault"), index, null).profileId, "beyin-memory");
});

test("token savings and memory leaks are not a security review; a leaked secret is", () => {
  for (const text of ["token optimizasyonuna bakın, hiçbir yerde sızıntı veya gereksiz bir şey olmasın", "token israfını bul, sızıntı olmasın", "bellek sızıntısı var, bak"]) {
    assert.notEqual(decide(prompt(text), index, null).profileId, "security-sensitive", text);
  }
  assert.equal(decide(prompt("sızıntı var mı, parola ve token kullanımına bak"), index, null).profileId, "security-sensitive");
});

test("a companion is named only where it is installed", () => {
  const home = tempDir("agentchef-companion-");
  const cwd = path.join(home, "project");
  const put = (...parts) => { const file = path.join(home, ...parts); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, "x"); };
  put(".claude", "skills", "mine", "SKILL.md");
  put("project", ".claude", "agents", "local.md");
  put(".codex", "skills", "theirs", "SKILL.md");
  put(".codex", "agents", "two_words.toml");
  put("project", ".codex", "agents", "near.toml");
  const has = (kind, name, extra) => companionInstalled(kind, name, { home, cwd, env: {}, ...extra });
  assert.equal(has("skills", "mine"), true);
  assert.equal(has("skills", "theirs"), false);
  assert.equal(has("skills", "theirs", { target: "codex" }), true);
  assert.equal(has("agents", "local"), true);
  assert.equal(has("agents", "local", { target: "codex" }), false);
  assert.equal(has("agents", "two-words", { target: "codex" }), true);
  assert.equal(has("agents", "two-words"), false);
  assert.equal(has("agents", "near", { target: "codex" }), true);
  for (const odd of [undefined, "", "relative", "//server/share"]) assert.equal(has("agents", "local", { cwd: odd }), false);
  // Neither has a folder of its own to look for.
  assert.equal(has("skills", "simplify"), true);
  assert.equal(has("skills", "anthropic-skills:deep-research"), true);

  const text = prompt("oyunun metinlerini ispanyolcaya çevir");
  assert.match(decide(text, index, null).line, /ceviri-lokalizasyon/);
  const without = decide(text, index, null, { installed: () => false });
  assert.equal(without.profileId, "localization");
  assert.doesNotMatch(without.line, /ceviri-lokalizasyon|İLK ADIM/);
  const agentless = decide(prompt("supabase tablosuna yeni sütun ekle migration yaz"), index, null, { installed: () => false });
  assert.match(agentless.line, /Agent: agentchef:code-mapper/);
});

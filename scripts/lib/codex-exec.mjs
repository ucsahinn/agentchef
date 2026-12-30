import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { cmdShimInvocation, resolveWindowsCli } from "./platform-command.mjs";
import { secretLikeCategory } from "./secret-classifier.mjs";

function safeFailureMessage(value) {
  const message = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
  const category = secretLikeCategory(message);
  return category ? `sensitive ${category} output omitted` : message.slice(0, 500);
}

// npm puts every ancestor node_modules/.bin on PATH, so an unrelated npm package
// named "codex" (a docs generator) can shadow OpenAI's CLI under `npm run`. A
// .cmd shim counts only when it points into @openai/codex; a native .exe counts.
export function resolveCodexCommand(env = process.env, platform = process.platform, fileSystem = fs) {
  if (env.AGENTCHEF_TEAM_CODEX_COMMAND) return env.AGENTCHEF_TEAM_CODEX_COMMAND;
  if (platform !== "win32") return "codex";
  const rejected = new Set();
  for (const candidate of codexBinariesOnPath(env, platform, fileSystem)) {
    if (!candidate.toLowerCase().endsWith(".cmd")) return candidate;
    let text = "";
    try { text = String(fileSystem.readFileSync(candidate, "utf8")); } catch { continue; }
    if (/@openai[\\/]codex/i.test(text) || /^\s*call\s+"%~dp0/im.test(text)) return candidate;
    rejected.add(candidate.toLowerCase());
  }
  const fallback = resolveWindowsCli("codex", env, fileSystem);
  return fallback && !rejected.has(fallback.toLowerCase()) ? fallback : "codex";
}

// Every codex.exe / codex.cmd on PATH, in shell order. A stale copy later on PATH still runs when a
// tool picks a binary itself: a Beyin channel whose version probe of the current codex.cmd timed out
// under load fell back to ~/.local/bin/codex.exe 0.147.0 (2026-10-28).
export function codexBinariesOnPath(env = process.env, platform = process.platform, fileSystem = fs) {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === "path");
  const pathApi = platform === "win32" ? path.win32 : path;
  const found = [];
  for (const directory of String((key && env[key]) || "").split(platform === "win32" ? ";" : path.delimiter).filter(Boolean)) {
    for (const name of platform === "win32" ? ["codex.exe", "codex.cmd"] : ["codex"]) {
      const candidate = pathApi.join(directory, name);
      try { if (fileSystem.statSync(candidate).isFile() && !found.some((entry) => entry.toLowerCase() === candidate.toLowerCase())) found.push(candidate); } catch { /* not here */ }
    }
  }
  return found;
}

// A ChatGPT account refuses a model the client's own catalog lacks: codex 0.147.0 listed only
// gpt-5.6-* and its gpt-6-luna role died with model_not_found, while 0.162.1 on the same account
// listed and ran it (measured 2026-10-29). `codex debug models` reads that catalog without a turn.
export function codexModelSlugs(stdout) {
  const models = JSON.parse(String(stdout || "")).models;
  if (!Array.isArray(models)) throw new Error("model list has no models array");
  return models.map((model) => model?.slug).filter((slug) => typeof slug === "string");
}

export function workerModelCheck({ command, version = "", model, probe }) {
  const label = `${command}${version ? ` (${version})` : ""}`;
  let slugs;
  try { slugs = codexModelSlugs(probe(command)); }
  catch (error) { return { ok: false, details: `${label} could not list its models (${safeFailureMessage(error.message)}); update this Codex CLI` }; }
  return slugs.includes(model)
    ? { ok: true, details: `${model} is in the model list of ${label}` }
    : { ok: false, details: `${model} is not in the model list of ${label}; a ChatGPT account refuses it with model_not_found, so every role and team worker on it fails. Update this Codex CLI or launch a current one` };
}

export function classifyFailure(message = "") {
  return /usage\s*limit|rate\s*limit|quota|too many requests|\b429\b|weekly limit|hour(?:ly)?\s*limit/i.test(String(message)) ? "usage_limit" : "exec_failed";
}

// H22: a transient failure (network, 5xx, a short rate-limit hint) is retried; a usage/quota limit never is, it keeps the
// usage_limit pause-and-resume path. Permanent failures (auth, model_not_found, bad request) are not retried either.
const USAGE_QUOTA = /usage\s*limit|weekly\s*limit|quota|plan\s*limit|hour(?:ly)?\s*limit|\d+[-\s]?hours?\s*limit|credits?/i;
const TRANSIENT = /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|network (?:error|is unreachable)|connection (?:reset|closed|refused|timed out|error)|stream (?:disconnected|closed|error)|temporar(?:y|ily)|overloaded|bad gateway|service unavailable|gateway time-?out|internal server error|\b(?:HTTP|status)[^\d]{0,12}(?:500|502|503|504|529)\b/i;
const RATE_HINT = /(?:try again|retry)(?: again)? in \d+(?:\.\d+)?\s*(?:ms|milliseconds?|s|secs?|seconds?)\b|retry-after/i;
const RETRY_AFTER_MAX_MS = 60_000;
// Milliseconds a failure message asks us to wait ("Retry-After: 30", "try again in 2s"), or null when it names none.
export function parseRetryAfterMs(message) {
  const text = String(message ?? "");
  const header = /retry-after\W{0,4}(\d+(?:\.\d+)?)/i.exec(text);
  if (header) return Math.round(Number(header[1]) * 1000);
  const hint = /(?:try again|retry)(?: again)? in (\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?)\b/i.exec(text);
  return hint ? Math.round(Number(hint[1]) * (/^m/i.test(hint[2]) ? 1 : 1000)) : null;
}
export function isTransientFailure(failure) {
  const message = String(failure?.message ?? failure ?? "");
  if (!message || ["spawn_error", "stdin_error"].includes(failure?.kind)) return false;
  if (USAGE_QUOTA.test(message)) return false;
  const wait = parseRetryAfterMs(message);
  if (wait !== null && wait > RETRY_AFTER_MAX_MS) return false;
  if (failure?.kind === "usage_limit") return RATE_HINT.test(message);
  return TRANSIENT.test(message) || RATE_HINT.test(message);
}
export function backoffMs(attempt, { base = 1000, cap = 30_000, random = Math.random, retryAfterMs = null } = {}) {
  const ceiling = Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
  const jittered = Math.round(ceiling * (0.5 + 0.5 * random()));
  // Never wait less than the server asked (Retry-After); isTransientFailure already refuses waits above 60 s.
  return retryAfterMs == null ? jittered : Math.max(jittered, Math.min(retryAfterMs, RETRY_AFTER_MAX_MS));
}
// factory({ attempt, threadId }) starts one exec; the returned promise also exposes the live child like spawnCodexExec does.
export function retryTransient(factory, { max = 3, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), random = Math.random, onRetry = () => {} } = {}) {
  let current = null;
  const run = (async () => {
    let attempt = 0, last = null;
    const stopped = () => current?.child?.agentChefStopped === true;
    for (;;) {
      current = factory({ attempt, threadId: last?.threadId || null });
      last = await current;
      if ((last.exitCode === 0 && !last.failure) || attempt >= max || stopped() || !isTransientFailure(last.failure)) return { ...last, retries: attempt };
      attempt += 1;
      const delay = backoffMs(attempt, { random, retryAfterMs: parseRetryAfterMs(last.failure?.message) });
      try { onRetry({ attempt, delay, failure: last.failure }); } catch { /* observer only */ }
      await sleep(delay);
      if (stopped()) return { ...last, retries: attempt - 1 };
    }
  })();
  Object.defineProperty(run, "child", { get: () => current?.child ?? null });
  return run;
}

export function parseExecEvent(line, result) {
  let event;
  try { event = JSON.parse(line); } catch { return false; }
  const type = event.type || event.event;
  if (type === "thread.started" && event.thread_id) result.threadId = event.thread_id;
  // A reconnect notice arrives as an "error" event; a turn that then completes did not fail.
  if (type === "turn.completed") { result.turns = (result.turns || 0) + 1; result.failure = null; }
  if (type === "turn.completed" && event.usage) result.usage = event.usage;
  if (type === "item.completed") {
    result.items.push(event.item);
    const item = event.item;
    if (item?.type === "agent_message" && typeof item.text === "string") result.finalMessage = item.text;
  }
  if (type === "turn.failed" || type === "error") { const rawMessage = event.message || event.error?.message || event.message_text || "Codex execution failed"; result.failure = { kind: classifyFailure(rawMessage), message: safeFailureMessage(rawMessage) }; }
  return true;
}

export function workerMcpOverrides(template = fs.readFileSync(new URL('../../templates/codex/profiles/team-worker.config.toml', import.meta.url), 'utf8')) {
  const servers = JSON.parse(fs.readFileSync(new URL('../../catalog/mcp-servers.json', import.meta.url), 'utf8')).servers;
  const required = ['node_repl', ...servers.map(server => server.name)];
  const blocks = new Map(); let current;
  for (const line of template.split(/\r?\n/)) {
    const header = /^\[mcp_servers\.([\w-]+)\]\s*$/.exec(line);
    if (header) {
      if (blocks.has(header[1]) || !required.includes(header[1])) throw new Error('Worker profile has an unknown or duplicate MCP table.');
      current = []; blocks.set(header[1], current);
    } else if (/^\s*\[/.test(line)) throw new Error('Worker profile may contain only MCP diet tables.');
    else if (current) current.push(line);
  }
  for (const name of required) if (!/^enabled\s*=\s*false\s*$/m.test((blocks.get(name) || []).join('\n'))) throw new Error(`Worker profile must park ${name}.`);
  if (!/^command\s*=\s*"node"\s*$/m.test(blocks.get('node_repl').join('\n'))) throw new Error('Worker node_repl requires its disabled transport stub.');
  return [...required.map(name => `mcp_servers.${name}.enabled=false`), 'mcp_servers.node_repl.command=node'];
}

// The worker's own Codex home may define MCP servers and plugins AgentChef does
// not catalog (a user's rea or reva, bundled plugins such as browser or pdf).
// Workers get an allowlist: every server or plugin not explicitly allowed is
// disabled for that one worker process; interactive sessions are untouched.
// Only table headers are read; values never leave the file.
export const WORKER_ALLOWED_MCP = Object.freeze([]);
export const WORKER_ALLOWED_PLUGIN_PREFIXES = Object.freeze(["agentchef@"]);
// Every key path a TOML text defines through table headers, dotted keys and inline tables. A server can be written any
// of those ways; strings and comments are skipped, so text inside them never counts as a definition.
function tomlKeyPaths(text) {
  const source = String(text || ""), paths = [];
  let at = 0, table = [];
  const skipString = () => {
    const quote = source[at], end = source.startsWith(quote.repeat(3), at) ? quote.repeat(3) : quote;
    at += end.length;
    while (at < source.length && !source.startsWith(end, at)) at += quote === '"' && source[at] === "\\" ? 2 : 1;
    at += end.length;
  };
  const skipBlank = (newlines) => {
    while (at < source.length) {
      if (source[at] === "#") while (at < source.length && source[at] !== "\n") at += 1;
      else if (" \t\r\uFEFF".includes(source[at]) || (newlines && source[at] === "\n")) at += 1;
      else return;
    }
  };
  const readKey = () => {
    const parts = [];
    for (;;) {
      skipBlank(false);
      if (source[at] === '"' || source[at] === "'") { const start = at; skipString(); parts.push(source.slice(start + 1, at - 1)); }
      else { const bare = /[A-Za-z0-9_-]+/y; bare.lastIndex = at; const match = bare.exec(source); if (!match) return parts; parts.push(match[0]); at = bare.lastIndex; }
      skipBlank(false);
      if (source[at] !== ".") return parts;
      at += 1;
    }
  };
  const readValue = (prefix) => {
    skipBlank(false);
    const open = source[at];
    if (open === "{" || open === "[") {
      const close = open === "{" ? "}" : "]";
      at += 1;
      while (at < source.length) {
        skipBlank(true);
        if (source[at] === close) { at += 1; return; }
        const before = at;
        if (open === "[") readValue([null]);
        else { const key = readKey(); if (key.length && source[at] === "=") { at += 1; paths.push([...prefix, ...key]); readValue([...prefix, ...key]); } }
        if (at === before) at += 1;
      }
    } else if (open === '"' || open === "'") skipString();
    else while (at < source.length && !",}]#\n".includes(source[at])) at += 1;
  };
  while (at < source.length) {
    skipBlank(true);
    if (source[at] === "[") { at += source[at + 1] === "[" ? 2 : 1; table = readKey(); paths.push(table); }
    else { const key = readKey(); if (key.length && source[at] === "=") { at += 1; paths.push([...table, ...key]); readValue([...table, ...key]); } }
    while (at < source.length && source[at] !== "\n") at += 1;
  }
  return paths;
}
export function userConfigTables(text) {
  const paths = tomlKeyPaths(text);
  const names = (root) => [...new Set(paths.filter((keys) => keys[0] === root && keys.length > 1).map((keys) => keys[1]))];
  return { servers: names("mcp_servers"), plugins: names("plugins") };
}
const TOML_BARE_KEY = /^[A-Za-z0-9_-]+$/;
const TOML_QUOTED_KEY = /^[A-Za-z0-9_.@:\/-]+$/;
export function workerUserConfigOverrides(configText, { allowedMcp = WORKER_ALLOWED_MCP, allowedPluginPrefixes = WORKER_ALLOWED_PLUGIN_PREFIXES, alreadyParked = [], quotedKeys = true } = {}) {
  const { servers, plugins } = userConfigTables(configText);
  const overrides = [];
  for (const name of servers) {
    if (allowedMcp.includes(name) || alreadyParked.includes(name)) continue;
    if (TOML_BARE_KEY.test(name)) overrides.push(`mcp_servers.${name}.enabled=false`);
    else if (quotedKeys && TOML_QUOTED_KEY.test(name)) overrides.push(`mcp_servers."${name}".enabled=false`);
  }
  for (const id of plugins) {
    // cmd.exe cannot carry a quoted key safely, so a codex.cmd launch keeps plugins.
    if (!quotedKeys || allowedPluginPrefixes.some((prefix) => id.startsWith(prefix)) || !TOML_QUOTED_KEY.test(id)) continue;
    overrides.push(`plugins."${id}".enabled=false`);
  }
  return overrides;
}
export function readWorkerCodexConfig(env = process.env) {
  const home = env.CODEX_HOME || path.join(env.USERPROFILE || env.HOME || "", ".codex");
  try { return fs.readFileSync(path.join(home, "config.toml"), "utf8"); } catch { return ""; }
}

// Lean worker turns: no reasoning summary, low verbosity, and the role's
// catalog modelReasoningEffort (ADR 009). A role missing from the catalog
// falls back to low for read-only and medium for writers.
let catalogEfforts;
function catalogEffort(role) {
  if (!catalogEfforts) {
    catalogEfforts = new Map();
    try {
      const catalog = JSON.parse(fs.readFileSync(new URL("../../catalog/agents.json", import.meta.url), "utf8"));
      for (const entry of [...(catalog.agents || []), ...(catalog.coordinators || [])]) {
        if (["low", "medium", "high"].includes(entry.modelReasoningEffort)) catalogEfforts.set(entry.name, entry.modelReasoningEffort);
      }
    } catch { /* fall back below */ }
  }
  return catalogEfforts.get(role);
}
export function workerEffort(role, sandbox) {
  return catalogEffort(role) || (sandbox === "read-only" ? "low" : "medium");
}

// An npm codex.cmd shim only forwards to a node entry script. Running that script with node directly keeps quoted TOML
// keys (plugins."pdf@openai-bundled".enabled=false) out of cmd.exe, which cannot carry a double quote safely.
// A wrapper that only does `call "%~dp0..\\x\\codex.cmd" %*` is followed (up to three hops) to the npm shim.
export function cmdShimNodeEntry(shimPath, readFile = (file) => fs.readFileSync(file, "utf8"), depth = 0) {
  let text;
  try { text = readFile(shimPath); } catch { return null; }
  const match = /"%(?:~dp0|dp0)%\\?([^"%\r\n]+\.(?:c|m)?js)"/i.exec(text);
  if (match) return path.win32.join(path.win32.dirname(shimPath), match[1]);
  const next = /^\s*call\s+"%~dp0%?([^"%\r\n]+\.cmd)"\s+%\*\s*$/im.exec(text);
  return next && depth < 3 ? cmdShimNodeEntry(path.win32.join(path.win32.dirname(shimPath), next[1]), readFile, depth + 1) : null;
}
let quotedKeyWarningShown = false;
export function workerInvocation({ command, platform = process.platform, env = process.env, build, readFile, exists = fs.existsSync, warn = (line) => process.stderr.write(line) }) {
  if (!(platform === "win32" && command.toLowerCase().endsWith(".cmd"))) return { invocation: { command, args: build(true) }, quotedKeys: true };
  const entry = cmdShimNodeEntry(command, readFile);
  if (entry && exists(entry)) return { invocation: { command: env.AGENTCHEF_TEAM_NODE || process.execPath, args: [entry, ...build(true)] }, quotedKeys: true };
  if (!quotedKeyWarningShown) { quotedKeyWarningShown = true; warn("agentchef team-run: codex.cmd has no node entry to call directly, so worker plugins and quoted MCP names stay enabled (cmd.exe cannot carry quoted keys).\n"); }
  return { invocation: cmdShimInvocation(command, build(false)), quotedKeys: false };
}

export function assertWorkerMcpBoundary(configTexts) {
  if (configTexts.some(text => /^\s*\[mcp_servers\.node_repl\]\s*$/m.test(text))) throw new Error('node_repl worker override must not enter global config templates.');
}

export function buildExecArgs({ worktree, sandbox, model = "gpt-6-luna", profile = "offline", schema, output, resumeThreadId, platform = process.platform, workerConfig = false, maxWorkers = 1, role = null, userConfig = "", quotedKeys = true, effort = null }) {
  const args = ["exec"];
  const diet = () => {
    if (!workerConfig) return;
    // maxWorkers is the run's live cap (checked here); one worker never fans out.
    if (!Number.isInteger(maxWorkers) || maxWorkers < 1 || maxWorkers > 8) throw new Error('Invalid live worker cap.');
    const catalogOverrides = workerMcpOverrides();
    for (const override of catalogOverrides) args.push('-c', override);
    const parked = catalogOverrides.map((entry) => /^mcp_servers\.([^.]+)\./.exec(entry)?.[1]).filter(Boolean);
    for (const override of workerUserConfigOverrides(userConfig, { alreadyParked: parked, quotedKeys })) args.push('-c', override);
    // A worker runs with features.multi_agent=false; max_threads=1 keeps it from
    // ever multiplying into N sub-threads if that feature is turned on.
    args.push('-c', 'agents.max_depth=1', '-c', 'agents.max_threads=1');
    args.push('-c', 'model_reasoning_summary=none', '-c', 'model_verbosity=low', '-c', `model_reasoning_effort=${["low", "medium", "high"].includes(effort) ? effort : workerEffort(role, sandbox)}`);
  };
  if (resumeThreadId) {
    // `resume` does not accept -C, -s, or --full-auto, and takes -p only before
    // its own name (Codex 0.179 rejects the old `-c profile=` form). The worktree
    // is supplied as spawn cwd; the sandbox is a config override.
    args.push("-p", profile, "resume", resumeThreadId, "--json", "-m", model, "--output-schema", schema, "-o", output, "-c", "features.multi_agent=false", "-c", "approval_policy=never", "-c", `sandbox_mode=${sandbox}`);
    if (platform === "win32") args.push("-c", "windows.sandbox=unelevated", "--ignore-rules");
    diet(); args.push("-");
    return args;
  }
  args.push("--json", "-C", worktree, "-s", sandbox, "-m", model, "-p", profile, "--output-schema", schema, "-o", output, "-c", "features.multi_agent=false", "-c", "approval_policy=never");
  if (platform === "win32") args.push("-c", "windows.sandbox=unelevated", "--ignore-rules");
  diet(); args.push("-");
  return args;
}

// Microsoft Store apps are started through WindowsApps folders, and the Codex worker sandbox may
// not start them: every command then fails with "CreateProcessAsUserW failed: 5". A terminal running Store
// PowerShell 7 puts that folder first on PATH, so Codex picks its pwsh.exe. Without those folders Codex uses an
// installed PowerShell 7 or Windows PowerShell, which the sandbox can start.
export function withoutStoreAliases(value) {
  return String(value ?? "").split(";").filter((entry) => !/[\\/]WindowsApps(?:[\\/]|"?$)/i.test(entry.trim())).join(";");
}

export function workerEnv({ runId, taskId, worktree, role, boardState, resources }, env = process.env, platform = process.platform) {
  const allow = new Set(String(env.AGENTCHEF_TEAM_WORKER_ENV_ALLOW ?? "").split(",").map((name) => name.trim()).filter(Boolean));
  // The key and the login variables Codex documents are kept by exact name; other CODEX_ and AGENTCHEF_ names are filtered.
  const safe = /^(?:OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|AZURE_OPENAI_API_KEY|CODEX_HOME|PATH|SystemRoot|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i;
  const sensitive = /(TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|PRIVATE_KEY|ACCESS_KEY|_KEY$|APIKEY$|_PAT$|_PWD$|_PASS$|^SSHPASS$|_AUTH$|_DSN$|CONNECTION_?STRING|(?:DATABASE|DB|REDIS|MONGO|MONGODB|POSTGRES|POSTGRESQL|MYSQL|AMQP)_?(?:URL|URI)$|COOKIE|SESSION|^(?:CODEX|AGENTCHEF)_.*KEY)/i;
  // A URL with a password in it is a credential whatever its name; proxy variables are how Codex reaches the network.
  const credentialUrl = (name, value) => !/^(?:https?|all|ftp|no)_proxy$/i.test(name) && /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s@]*:[^/?#\s@]+@/i.test(String(value));
  const result = {};
  for (const [name, value] of Object.entries(env)) {
    if (name === "BEYIN_CHILD") continue;
    if ((!sensitive.test(name) && !credentialUrl(name, value)) || safe.test(name) || allow.has(name)) result[name] = value;
  }
  delete result.AGENTCHEF_TEAM_WORKER_ENV_ALLOW;
  if (platform === "win32") for (const name of Object.keys(result)) if (name.toLowerCase() === "path") result[name] = withoutStoreAliases(result[name]);
  Object.assign(result, { AGENTCHEF_TEAM_RUN: runId, AGENTCHEF_TEAM_TASK: taskId, AGENTCHEF_TEAM_WORKTREE: worktree, AGENTCHEF_TEAM_ROLE: role, AGENTCHEF_ROUTING_HINT: "off", AGENTCHEF_BOARD_STATE: boardState });
  if (resources) Object.assign(result, { npm_config_cache: resources.cache, NPM_CONFIG_CACHE: resources.cache, AGENTCHEF_PORT_START: String(resources.portStart), AGENTCHEF_PORT_END: String(resources.portEnd) });
  return result;
}

export function buildViewerPaneArgs({ root, state, worktree, runId, taskId, title = `${runId} ${taskId}` }) {
  return ["-w", "0", "new-tab", "--title", title, "node", path.join(root, "scripts", "team-run.mjs"), "watch", "--run", runId, "--task", taskId, "--state", state];
}

export function openViewerPane({ root, state, worktree, runId, taskId, title = `${runId} ${taskId}`, env = process.env, platform = process.platform } = {}) {
  if (env.AGENTCHEF_TEAM_PANE === "off" || platform !== "win32") return null;
  const wt = resolveWindowsCli("wt", env);
  if (!wt) return null;
  const args = buildViewerPaneArgs({ root, state, worktree, runId, taskId, title });
  const invocation = wt.toLowerCase().endsWith(".cmd") ? cmdShimInvocation(wt, args) : { command: wt, args };
  try { spawn(invocation.command, invocation.args, { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: invocation.options?.windowsVerbatimArguments }).unref(); return true; } catch { return null; }
}

export function stopChild(child, { createdAt, cmdShim = child?.agentChefCmdShim === true, platform = process.platform, processRows = readProcessRows, signal = (pid) => process.kill(pid) } = {}) {
  if (!child || !Number.isInteger(child.pid)) return false;
  child.agentChefStopped = true; // retryTransient must not bring a stopped worker back
  // Windows stops one process at a time: a worker behind a shim or a node wrapper is a tree, and all of it must go.
  if (platform === "win32" && (cmdShim || createdAt)) {
    if (!createdAt) return false;
    // One query identifies the root and every descendant at once, right before they are stopped. A failed query says
    // nothing about the descendants, so they are left alone. The handle of a direct child is still ours to stop: a worker
    // past its limit must not keep running. The answer stays false, because its descendants may live on.
    const rows = queryTwice(processRows);
    if (!rows) {
      if (!cmdShim) { try { child.kill(); } catch { /* it already ended */ } }
      return false;
    }
    const root = rows.find((row) => row.pid === child.pid);
    // The query worked, so a missing or younger root has ended. Without a tree stop only the handle of a direct child is
    // safe to signal; a shim's handle would leave the worker running.
    if (!root || Date.parse(root.createdAt) !== Date.parse(createdAt)) {
      if (cmdShim) return false;
      try { return child.kill(); } catch { return false; }
    }
    for (const entry of processDescendants(rows, child.pid, createdAt).sort((a, b) => b.depth - a.depth)) {
      try { signal(entry.pid); } catch { /* it already ended */ }
    }
    try { signal(child.pid); return true; } catch { return false; }
  }
  if (platform !== "win32") {
    if (!createdAt || processCreatedAt(child.pid, platform) !== createdAt) return false;
    try {
      process.kill(-child.pid, "SIGTERM");
      const pid = child.pid;
      const forceStop = () => {
        if (processCreatedAt(pid, platform) !== createdAt) return;
        try { process.kill(-pid, "SIGKILL"); } catch {}
      };
      const timer = setTimeout(forceStop, 250);
      timer.unref?.();
      return true;
    } catch { return false; }
  }
  try { return child.kill(); } catch { return false; }
}

function childProcessIdentity(pid) {
  if (process.platform !== "win32") return null;
  const value = execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`], { encoding: "utf8", timeout: 3000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
  return { createdAt: new Date(value).toISOString() };
}
// Windows keeps a dead parent's id on its children and reuses process ids, so a matching parent id alone proves nothing:
// a child cannot be older than its parent. With either time unknown the process is left alone, and so is everything below it.
export function processDescendants(rows, rootPid, rootCreatedAt) {
  const result = [], seen = new Set([rootPid]);
  const visit = (parent, since, depth) => {
    for (const row of rows.filter((entry) => entry.parent === parent)) {
      if (seen.has(row.pid) || !(Date.parse(row.createdAt) >= since)) continue;
      seen.add(row.pid); result.push({ pid: row.pid, createdAt: row.createdAt, depth }); visit(row.pid, Date.parse(row.createdAt), depth + 1);
    }
  };
  visit(rootPid, Date.parse(rootCreatedAt), 1);
  return result;
}
// Parent id and start time of every process. There are always processes, so an empty list is a failed query too.
function readProcessRows() {
  const script = "$ErrorActionPreference = 'Stop'; $rows = Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate -is [datetime]) { [pscustomobject]@{ pid=[int]$_.ProcessId; parent=[int]$_.ParentProcessId; createdAt=$_.CreationDate.ToUniversalTime().ToString('o') } } }; ConvertTo-Json -InputObject @($rows) -Compress";
  // Both attempts together stay inside the check watchdog's 30 s stop grace.
  const value = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 10_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
  return JSON.parse(value || "[]");
}
function queryTwice(query) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try { const rows = query(); if (rows.length) return rows; } catch { /* one more try */ }
  }
  return null;
}
export function processCreatedAt(pid, platform = process.platform) {
  if (!Number.isInteger(pid)) return null;
  if (platform === "win32") { try { return childProcessIdentity(pid)?.createdAt || null; } catch { return null; } }
  try {
    const value = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 3000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return value || null;
  } catch { return null; }
}
export function isProcessAlive(pid, platform = process.platform) {
  if (!Number.isInteger(pid)) return false;
  try { process.kill(pid, 0); } catch (error) { if (error.code !== "EPERM") return false; } // EPERM: it runs under another account
  if (platform === "win32") return true;
  try {
    const state = execFileSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8", timeout: 3000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return Boolean(state) && !state.startsWith("Z");
  } catch (error) { return error.status !== 1; } // 1: no such process; a timeout proves nothing
}
export function spawnCodexExec({ prompt, worktree, runDir, schema, output, runId, taskId, role, boardState, sandbox, model, profile, resumeThreadId, onActivity = () => {}, onUsage = () => {}, env = process.env, platform = process.platform, spawnImpl = spawn, maxWorkers = 1, resources, effort = null, onEvent = null }) {
  fs.mkdirSync(runDir, { recursive: true });
  const eventsPath = path.join(runDir, "events.jsonl");
  const stderrPath = path.join(runDir, "stderr.log");
  const result = { exitCode: null, signal: null, threadId: null, usage: null, finalMessage: null, items: [], failure: null };
  const command = resolveCodexCommand(env, platform);
  const { invocation } = workerInvocation({ command, platform, env, build: (quotedKeys) => buildExecArgs({ worktree, sandbox, model, profile, schema, output, resumeThreadId, platform, workerConfig: true, maxWorkers, role, effort, userConfig: readWorkerCodexConfig(env), quotedKeys }) });
  let childRef = null;
  const execution = new Promise((resolve, reject) => {
    let pendingLine = "";
    function appendEventLine(line) {
      const category = secretLikeCategory(line);
      const record = category ? JSON.stringify({ type: "event.omitted", category }) : line;
      fs.appendFileSync(eventsPath, record + "\n");
    }
    let stderr = "";
    let done = false;
    const child = spawnImpl(invocation.command, invocation.args, { cwd: worktree, env: workerEnv({ runId, taskId, worktree, role, boardState, resources }, env), stdio: ["pipe", "pipe", "pipe"], detached: platform !== "win32", windowsHide: true, windowsVerbatimArguments: invocation.options?.windowsVerbatimArguments });
    childRef = child;
    const noteActivity = () => { try { onActivity(); } catch { /* the next output chunk records it again */ } };
    child.agentChefCmdShim = invocation.command.toLowerCase().endsWith(".cmd") || invocation.command.toLowerCase().endsWith("cmd.exe");
    const finish = () => {
      if (done) return;
      done = true;
      if (pendingLine.trim()) parseExecEvent(pendingLine, result);
      if (pendingLine.trim()) {
        appendEventLine(pendingLine);
      }
      if (stderr) {
        const category = secretLikeCategory(stderr);
        fs.appendFileSync(stderrPath, category ? `[sensitive ${category} stderr omitted]\n` : stderr);
      }
      if (result.failure) result.failure.message = safeFailureMessage(result.failure.message);
      if (result.exitCode !== 0 && !result.failure) { const rawMessage = stderr.trim() || result.finalMessage || `Codex exited with ${result.exitCode ?? result.signal}`; result.failure = { kind: classifyFailure(rawMessage), message: safeFailureMessage(rawMessage) }; }
      resolve({ ...result });
    };
    // Decode across chunk boundaries: a split multi-byte character (Turkish text) must not turn into U+FFFD.
    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");
    child.stdout?.on("data", (chunk) => {
      const text = String(chunk);
      noteActivity();
      const lines = (pendingLine + text).split(/\r?\n/);
      pendingLine = lines.pop() || "";
      for (const line of lines) if (line.trim()) {
        appendEventLine(line);
        parseExecEvent(line, result);
        if (onEvent) { try { onEvent(JSON.parse(line)); } catch { /* a stuck-detector hook must not break the stream */ } }
        if (result.usage && /"turn.completed"/.test(line)) { try { onUsage(result.usage, result.turns || 0); } catch { /* a budget hook must not break the stream */ } }
      }
    });
    child.stderr?.on("data", (chunk) => { const text = String(chunk); stderr = (stderr + text).slice(-200_000); noteActivity(); });
    child.once("error", (error) => { if (!done) { result.failure = { kind: "spawn_error", message: error.message }; reject(error); } });
    child.once("close", (code, signal) => { result.exitCode = code; result.signal = signal; finish(); });
    child.stdin?.on("error", (error) => { if (error.code !== "EPIPE" && !result.failure) result.failure = { kind: "stdin_error", message: error.message }; });
    try { child.stdin?.end(prompt); } catch (error) { if (error.code !== "EPIPE") result.failure = { kind: "stdin_error", message: error.message }; }
  });
  Object.defineProperty(execution, "child", { get: () => childRef });
  return execution;
}

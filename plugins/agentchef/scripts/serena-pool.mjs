#!/usr/bin/env node
// A deliberately small stdio MCP bridge plus loopback-only manager.  The
// bridge is cheap per Codex client; the manager starts a pinned Serena/LSP
// child only after a semantic tool call and shares it by project root.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

// Windows looks for a bare command such as `uvx` in the working directory
// before PATH unless the SPAWNING process has this variable set; setting it
// only in a child's env does not help (measured). The backend starts with the
// project folder as its working directory, so a `uvx.exe` committed to a repo
// would otherwise run on the first semantic call.
if (process.platform === "win32") process.env.NoDefaultCurrentDirectoryInExePath = "1";

// v1.7.0: fixes GHSA-pp25-4cg4-qcr9 (template injection in a project's mode
// config -> code execution on project activation), which affects <= 1.6.1.
const SERENA_SOURCE = "949a27ef1e5fda1a6e7b561e777bcece345c6ffd";
const PROTOCOL_VERSION = "2025-11-25";
const DEFAULT_IDLE_TTL_MS = 15 * 60 * 1000;
const MANAGER_START_TIMEOUT_MS = 30_000;
export const TOOL_NAMES = [
  "get_current_config", "initial_instructions", "list_memories", "read_memory",
  "search_for_pattern", "find_symbol", "find_declaration", "find_implementations",
  "find_referencing_symbols", "get_symbols_overview", "get_diagnostics_for_file"
];

// The bridge exposes only TOOL_NAMES, but the backend listens on a loopback
// port without the pool token, so any local process could call Serena's
// editing and memory-writing tools directly (measured: 23 tools, 9 of them
// writing). The backend is started with this mode so those tools do not exist
// at all; switch_modes is excluded so the mode cannot be lifted.
const WRITE_CAPABLE_TOOLS = [
  "create_text_file", "replace_content", "replace_lines", "delete_lines", "insert_at_line",
  "replace_symbol_body", "insert_after_symbol", "insert_before_symbol", "rename_symbol", "safe_delete_symbol",
  "replace_in_files",
  "write_memory", "edit_memory", "delete_memory", "rename_memory",
  "execute_shell_command", "switch_modes", "remove_project", "onboarding"
];
const READ_ONLY_MODE_VERSION = "read-only-mode-v2";
// A manager outlives the file it was started from; a bridge uses only one that
// reports its own launch profile, or an update would never apply. The profile
// includes this file's own content: a change to the manager's code (a new
// endpoint, a fix) must also move bridges off a manager of the older file.
export const MANAGER_PROFILE = `${SERENA_SOURCE}:${READ_ONLY_MODE_VERSION}:${crypto.createHash("sha256").update(fs.readFileSync(fileURLToPath(import.meta.url))).digest("hex").slice(0, 16)}`;

function readOnlyModeYaml() {
  return [
    "description: AgentChef Serena pool - read-only; a direct loopback client stays read-only too",
    "prompt: |",
    "  Read-only analysis mode. Do not modify files or memories.",
    "excluded_tools:",
    ...WRITE_CAPABLE_TOOLS.map((name) => `  - ${name}`),
    "included_optional_tools: []",
    ""
  ].join("\n");
}

function readOnlyModePath() {
  const target = path.join(stateDirectory(), "agentchef-read-only-mode.yml");
  const content = readOnlyModeYaml();
  let current = null;
  try { current = fs.readFileSync(target, "utf8"); } catch { /* absent */ }
  if (current !== content) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, content, "utf8");
    fs.renameSync(temporary, target);
  }
  return target;
}

function defaultProjectRoot(candidate) {
  return fs.realpathSync.native(path.resolve(candidate));
}

function keyForProject(root) {
  const normalized = process.platform === "win32" ? root.toLowerCase() : root;
  return crypto.createHash("sha256").update(`${process.platform}\0${normalized}\0${SERENA_SOURCE}\0streamable-http\0${READ_ONLY_MODE_VERSION}`).digest("hex");
}

export function createSerenaPool({
  resolveProjectRoot = defaultProjectRoot,
  startBackend,
  stopBackend,
  clock = () => Date.now(),
  idleTtlMs = DEFAULT_IDLE_TTL_MS
} = {}) {
  if (typeof startBackend !== "function" || typeof stopBackend !== "function") {
    throw new TypeError("createSerenaPool requires startBackend and stopBackend functions.");
  }
  if (!Number.isFinite(idleTtlMs) || idleTtlMs < 1) throw new RangeError("idleTtlMs must be a positive number.");
  const entries = new Map();
  const starting = new Map();

  async function ensure(candidate) {
    const root = resolveProjectRoot(candidate);
    const key = keyForProject(root);
    const existing = entries.get(key);
    if (existing) {
      existing.lastUsedAt = clock();
      return Object.assign(existing.backend, { key, root: existing.root });
    }
    if (starting.has(key)) return starting.get(key);
    const pending = (async () => {
      const backend = await startBackend(root, key);
      const child = backend?.child;
      if ((child?.exitCode !== null && child?.exitCode !== undefined) || (child?.signalCode !== null && child?.signalCode !== undefined)) {
        throw new Error("Serena backend exited before it became available.");
      }
      const entry = { key, root, backend, startedAt: clock(), lastUsedAt: clock() };
      entries.set(key, entry);
      const evict = () => {
        if (entries.get(key) === entry) entries.delete(key);
      };
      if (backend?.child && typeof backend.child.once === "function") {
        backend.child.once("exit", evict);
        backend.child.once("error", evict);
      }
      return Object.assign(backend, { key, root });
    })();
    starting.set(key, pending);
    try {
      return await pending;
    } finally {
      starting.delete(key);
    }
  }

  async function reclaimIdle() {
    const now = clock();
    const reclaimed = [];
    for (const [key, entry] of entries) {
      if (now - entry.lastUsedAt < idleTtlMs) continue;
      entries.delete(key);
      await stopBackend(entry.backend, entry);
      reclaimed.push({ key, root: entry.root });
    }
    return reclaimed;
  }

  async function close() {
    const entriesToClose = [...entries.values()];
    entries.clear();
    for (const entry of entriesToClose) await stopBackend(entry.backend, entry);
  }

  async function discard(backend) {
    for (const [key, entry] of entries) {
      if (entry.backend !== backend) continue;
      entries.delete(key);
      await stopBackend(entry.backend, entry);
      return true;
    }
    return false;
  }

  // A bridge that disconnects releases its per-backend Serena sessions; before,
  // they stayed in memory as long as the project backend stayed busy.
  function releaseClient(clientId) {
    const released = [];
    for (const entry of entries.values()) {
      const session = entry.backend?.sessions?.get(clientId);
      if (!session) continue;
      entry.backend.sessions.delete(clientId);
      if (!session.sessionId) continue;
      if (session.sessionId) released.push({ endpoint: entry.backend.endpoint, sessionId: session.sessionId });
    }
    return released;
  }

  return {
    ensure,
    reclaimIdle,
    discard,
    close,
    releaseClient,
    snapshot: () => [...entries.values()].map(({ key, root, startedAt, lastUsedAt, backend }) => ({ key, root, startedAt, lastUsedAt, pid: backend?.pid ?? null }))
  };
}

function codexHome() {
  return path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"));
}

function stateDirectory() {
  return path.join(codexHome(), "serena-pool");
}

// The Codex and Claude targets each install a copy of this file. With one
// fixed port, two different copies (one target updated, the other not) kept
// replacing each other's manager, and every replacement stopped the other
// side's Serena backends. The default port is derived from the manager
// profile: identical copies share one manager, different ones run side by
// side until the copies match again. An explicit port still wins.
export function poolPort() {
  // The token lives in the state directory, so a manager started with another
  // CODEX_HOME cannot authenticate this one: the port follows that directory.
  const state = process.platform === "win32" ? stateDirectory().toLowerCase() : stateDirectory();
  const derived = 44787 + (Number.parseInt(crypto.createHash("sha256").update(`${MANAGER_PROFILE}\0${state}`).digest("hex").slice(0, 8), 16) % 200);
  const parsed = Number.parseInt(process.env.AGENTCHEF_SERENA_POOL_PORT || process.env.CODEX_CHEF_SERENA_POOL_PORT || String(derived), 10);
  if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) throw new Error("AGENTCHEF_SERENA_POOL_PORT must be an integer from 1024 to 65535.");
  return parsed;
}

// Windows reserves port ranges that no listing shows (Hyper-V, WSL, WinNAT
// exclusions); on one machine every port from 44787 to 48715 refused to bind,
// so the derived port could never be used. When the preferred port cannot be
// bound, the manager walks a fixed sequence of fallback ports and records the
// one it bound in the state directory, where the bridges read it. The
// sequence is the same for every manager of one state directory, so two
// managers started at once reach the same port and the second one finds the
// first instead of running beside it.
const PORT_FLOOR = 1024;
const PORT_SPAN = 65535 - PORT_FLOOR + 1;
const PORT_SCAN_STRIDE = 1009;
const PORT_SCAN_LIMIT = 256;
let activePort = null;

export function fallbackPort(preferred, step) {
  return PORT_FLOOR + ((preferred - PORT_FLOOR + step * PORT_SCAN_STRIDE) % PORT_SPAN);
}

function managerPort() {
  return activePort ?? poolPort();
}

// One record per profile: with a shared record one copy was led to the other
// copy's manager, and replacing it killed that side's live work.
function portRecordPath() {
  return path.join(stateDirectory(), `port-${crypto.createHash("sha256").update(MANAGER_PROFILE).digest("hex").slice(0, 16)}`);
}

// The port this profile's manager recorded, or null.
export function recordedPort() {
  try {
    const parsed = JSON.parse(fs.readFileSync(portRecordPath(), "utf8"));
    return Number.isInteger(parsed.port) && parsed.port >= PORT_FLOOR && parsed.port <= 65535 ? parsed.port : null;
  } catch {
    return null;
  }
}

function writePortRecord(port) {
  const target = portRecordPath();
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify({ port, profile: MANAGER_PROFILE, pid: process.pid })}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, target);
}

function clearPortRecord() {
  try {
    if (JSON.parse(fs.readFileSync(portRecordPath(), "utf8")).pid === process.pid) fs.unlinkSync(portRecordPath());
  } catch { /* another manager's record, or none */ }
}

// A concurrent starter may still be writing the file: wait briefly for a
// non-empty token instead of authenticating with an empty bearer.
function readTokenFile(tokenPath) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const token = fs.readFileSync(tokenPath, "utf8").trim();
    if (token) return token;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  throw new Error("Serena pool token file is empty.");
}

function loadOrCreateToken() {
  const directory = stateDirectory();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const tokenPath = path.join(directory, "token");
  try {
    return readTokenFile(tokenPath);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const token = crypto.randomBytes(32).toString("base64url");
  try {
    fs.writeFileSync(tokenPath, `${token}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    return token;
  } catch (error) {
    if (error?.code === "EEXIST") return readTokenFile(tokenPath);
    throw error;
  }
}

// The bearer token goes only to a listener that first proves it knows the
// token: on a shared host another user could bind the loopback port before the
// manager does, and must never receive the token.
const HELLO_LABEL = "agentchef-serena-pool-hello:";
// The proof binds the port, so a listener on another port cannot relay the
// real manager's answer; it is checked before every authenticated request,
// because the manager can exit and another process take its port.
function helloProof(token, port, nonce) {
  return crypto.createHmac("sha256", token).update(`${HELLO_LABEL}${port}:${nonce}`).digest("hex");
}

export async function proveManager(port, token, timeoutMs) {
  const nonce = crypto.randomBytes(16).toString("hex");
  const reply = await rawRequestJson({ port, pathName: `/hello?nonce=${nonce}`, timeoutMs });
  const expected = Buffer.from(helloProof(token, port, nonce));
  const given = Buffer.from(String(reply?.proof || ""));
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new Error("The listener on the pool port did not prove it is this pool's manager.");
  }
}

async function requestJson(options) {
  if (options.token) {
    const port = options.port ?? managerPort();
    try {
      await proveManager(port, options.token, Math.min(options.timeoutMs ?? 1500, 5_000));
    } catch (error) {
      error.notSent = true;
      throw error;
    }
    return rawRequestJson({ ...options, port });
  }
  return rawRequestJson(options);
}

function rawRequestJson({ pathName, method = "GET", body, token, timeoutMs = 1500, port = null }) {
  const serialized = body === undefined ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: "127.0.0.1",
      port: port ?? managerPort(),
      path: pathName,
      method,
      timeout: timeoutMs,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(serialized ? { "content-type": "application/json", "content-length": Buffer.byteLength(serialized) } : {})
      }
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { /* manager errors are intentionally generic */ }
        if ((response.statusCode || 500) >= 300) {
          const error = new Error(parsed?.error || `Serena pool manager returned HTTP ${response.statusCode}.`);
          error.statusCode = response.statusCode;
          reject(error);
          return;
        }
        resolve(parsed);
      });
    });
    request.once("timeout", () => request.destroy(new Error("Serena pool manager timed out.")));
    request.once("error", (error) => {
      if (error.code === "ECONNREFUSED") error.notSent = true;
      reject(error);
    });
    if (serialized) request.write(serialized);
    request.end();
  });
}

// The port where a manager of this profile answers (the recorded or the
// preferred one), or null. Any other listener, including a manager of another
// profile, is left alone.
async function findManager(token, timeoutMs) {
  for (const port of new Set([recordedPort(), poolPort()].filter(Boolean))) {
    try {
      const health = await requestJson({ port, pathName: "/health", token, timeoutMs });
      if (health?.ok === true && health.profile === MANAGER_PROFILE) return port;
    } catch { /* a dead port, a manager of another state directory (401), or another service */ }
  }
  return null;
}

// Managers of other profiles run beside this one and are never stopped here:
// their sessions may still be working. An unused one exits by itself (see the
// idle timer in runManager).
let managerStart = null;
function ensureManager(token) {
  managerStart ||= startManager(token).finally(() => { managerStart = null; });
  return managerStart;
}

async function startManager(token) {
  const found = await findManager(token, 350);
  if (found) {
    activePort = found;
    return;
  }
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "manager"], {
    cwd: codexHome(), detached: true, stdio: "ignore", windowsHide: true, env: process.env
  });
  child.unref();
  // Under load a new Node process can take several seconds to listen.
  const deadline = Date.now() + MANAGER_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const ready = await findManager(token, 500);
    if (ready) {
      activePort = ready;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`Serena pool manager did not become ready (preferred port ${poolPort()}, recorded port ${recordedPort() ?? "none"}); set AGENTCHEF_SERENA_POOL_PORT to a free port if this persists.`);
}

function writeStdio(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function toolList() {
  return TOOL_NAMES.map((name) => ({
    name,
    description: "Read-only Serena semantic code-intelligence operation routed through the project-keyed local pool.",
    inputSchema: { type: "object", additionalProperties: true }
  }));
}

// An explicit --project-root (Claude passes ${CLAUDE_PROJECT_DIR}) wins.
// Otherwise the nearest folder above the working directory that holds .git or
// .serena/project.yml is the project, so a session started in a subfolder
// shares the repository's backend instead of indexing only that subfolder.
// The walk stops below the home directory: a dotfiles repository or a
// .serena folder in the home must never turn the whole home into the project.
export function resolveBridgeProjectRoot(argv = process.argv.slice(3), cwd = process.cwd(), home = os.homedir()) {
  const flag = argv.indexOf("--project-root");
  const explicit = flag >= 0 ? argv[flag + 1] : null;
  if (explicit && !explicit.includes("${")) return path.resolve(explicit);
  const same = (left, right) => (process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right);
  const stop = path.resolve(home);
  let current = path.resolve(cwd);
  for (;;) {
    if (same(current, stop)) return path.resolve(cwd);
    if (fs.existsSync(path.join(current, ".git")) || fs.existsSync(path.join(current, ".serena", "project.yml"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(cwd);
    current = parent;
  }
}

let cachedBridgeProjectRoot = null;
function bridgeProjectRoot() {
  cachedBridgeProjectRoot ||= resolveBridgeProjectRoot();
  return cachedBridgeProjectRoot;
}

async function runBridge() {
  const token = loadOrCreateToken();
  // The handshake never waits for the manager: a slow start would cost the
  // session its server. The first call waits for it and reports a failure.
  ensureManager(token).catch(() => {});
  const clientId = crypto.randomUUID();
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) void handleBridgeMessage(line, { token, clientId });
  });
  process.stdin.on("end", () => {
    // Release this client's Serena sessions; never delay the exit for long.
    requestJson({ pathName: "/release-client", method: "POST", token, timeoutMs: 1000, body: { clientId } })
      .catch(() => {})
      .finally(() => process.exit(0));
  });
}

async function handleBridgeMessage(line, { token, clientId }) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return;
  if (message.method === "initialize") {
    if (message.id !== undefined) writeStdio({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "serena-project-pool", version: "0.1.0" } } });
    return;
  }
  if (message.method === "notifications/initialized") return;
  if (message.method === "tools/list") {
    if (message.id !== undefined) writeStdio({ jsonrpc: "2.0", id: message.id, result: { tools: toolList() } });
    return;
  }
  if (message.method !== "tools/call") {
    if (message.id !== undefined) writeStdio({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found." } });
    return;
  }
  const toolName = message.params?.name;
  if (!TOOL_NAMES.includes(toolName)) {
    if (message.id !== undefined) writeStdio({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "Tool is not allowlisted by Serena pool." } });
    return;
  }
  try {
    // A session opened in the home folder has no project to index.
    if (path.relative(os.homedir(), bridgeProjectRoot()) === "") throw new Error("the project is the whole home folder; open the session in a project folder to use Serena.");
    // Worst case is a 180 s first startup followed by a 175 s tool call.
    const call = () => requestJson({
      pathName: "/call-tool",
      method: "POST",
      token,
      timeoutMs: BRIDGE_CALL_TIMEOUT_MS,
      body: { clientId, projectRoot: bridgeProjectRoot(), toolName, arguments: message.params?.arguments || {} }
    });
    let result;
    try {
      result = await call();
    } catch (error) {
      // Retried only when the call never left: the manager did not prove
      // itself or refused the connection (it shut down after idling). After a
      // timeout or a dropped connection it may be queued or already running.
      if (!error?.notSent) throw error;
      await ensureManager(token);
      result = await call();
    }
    // The client's id goes last: the backend's response carries the id of the
    // pool's own request to Serena, and spreading it after the client's id
    // answered every call with that id, so a client waited out the timeout
    // for any call whose id was not 2.
    if (message.id !== undefined) writeStdio({ ...(result.response || { error: { code: -32603, message: "Serena pool returned no tool response." } }), jsonrpc: "2.0", id: message.id });
  } catch (error) {
    if (message.id !== undefined) writeStdio({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: `Serena pool request failed: ${error.message}`, data: { reason: error.message } } });
  }
}

function reserveLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

async function launchSerena(root) {
  const port = await reserveLoopbackPort();
  const child = spawn("uvx", [
    "--from", `git+https://github.com/oraios/serena.git@${SERENA_SOURCE}`,
    "serena", "start-mcp-server", "--transport", "streamable-http", "--host", "127.0.0.1", "--port", String(port),
    "--context", "codex", "--add-mode", readOnlyModePath(), "--project", root, "--enable-web-dashboard", "False", "--open-web-dashboard", "False"
  ], {
    cwd: root,
    detached: process.platform !== "win32",
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, UV_CACHE_DIR: path.join(stateDirectory(), "uv-cache") }
  });
  child.unref();
  return { pid: child.pid, child, endpoint: `http://127.0.0.1:${port}/mcp`, sessions: new Map(), queue: Promise.resolve() };
}

async function stopSerena(backend) {
  if (!backend?.child || backend.child.exitCode !== null || !backend.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(backend.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 10000 });
  } else {
    try { process.kill(-backend.pid, "SIGTERM"); } catch { return; /* already gone */ }
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && backend.child.exitCode === null && backend.child.signalCode === null) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (backend.child.exitCode === null && backend.child.signalCode === null) {
      try { process.kill(-backend.pid, "SIGKILL"); } catch { /* already gone */ }
    }
  }
}

export function parseMcpResponse(response, text) {
  const sessionId = response.headers["mcp-session-id"];
  const contentType = String(response.headers["content-type"] || "");
  if (!text.trim()) return { sessionId, response: null };
  if (contentType.includes("application/json")) return { sessionId, response: JSON.parse(text) };
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).find((line) => line.startsWith("data:"));
    if (data) return { sessionId, response: JSON.parse(data.slice(5).trim()) };
  }
  throw new Error("Serena returned an unsupported MCP response.");
}

const TOOL_CALL_TIMEOUT_MS = 175_000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
const BRIDGE_CALL_TIMEOUT_MS = 180_000 + TOOL_CALL_TIMEOUT_MS + 10_000;

export function postMcp(endpoint, payload, sessionId, { timeoutMs = 0 } = {}) {
  const target = new URL(endpoint);
  const serialized = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: target.hostname, port: target.port, path: target.pathname, method: "POST", headers: {
      accept: "application/json, text/event-stream", "content-type": "application/json", "content-length": Buffer.byteLength(serialized),
      "mcp-protocol-version": PROTOCOL_VERSION, ...(sessionId ? { "mcp-session-id": sessionId } : {})
    } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if ((response.statusCode || 500) >= 300) return reject(new Error(`Serena MCP returned HTTP ${response.statusCode}.`));
        try { resolve(parseMcpResponse(response, text)); } catch (error) { reject(error); }
      });
    });
    if (timeoutMs > 0) {
      request.setTimeout(timeoutMs, () => {
        const error = new Error(`Serena tool call timed out after ${Math.round(timeoutMs / 1000)} s.`);
        error.code = "SERENA_CALL_TIMEOUT";
        request.destroy(error);
      });
    }
    request.once("error", reject);
    request.write(serialized);
    request.end();
  });
}

function deleteMcpSession(endpoint, sessionId) {
  const target = new URL(endpoint);
  return new Promise((resolve) => {
    const request = http.request({ hostname: target.hostname, port: target.port, path: target.pathname, method: "DELETE", timeout: 1500, headers: {
      "mcp-protocol-version": PROTOCOL_VERSION, "mcp-session-id": sessionId
    } }, (response) => { response.resume(); response.on("end", resolve); });
    request.once("timeout", () => request.destroy());
    request.once("error", () => resolve());
    request.end();
  });
}

export async function waitForSession(backend, clientId) {
  const existing = backend.sessions.get(clientId);
  if (existing?.sessionId) return existing.sessionId;
  if (existing?.pending) return existing.pending;
  const pending = (async () => {
    // A first pinned uvx install can download/build Python wheels. This is
    // deliberately off the MCP startup path, but its one semantic call gets
    // the same bounded 180-second budget as the configured tool timeout.
    const deadline = Date.now() + 180000;
    let lastError;
    while (Date.now() < deadline) {
      if ((backend.child?.exitCode !== null && backend.child?.exitCode !== undefined)
        || (backend.child?.signalCode !== null && backend.child?.signalCode !== undefined)) {
        throw new Error("Pinned Serena exited before it became ready.");
      }
      try {
        const initialized = await postMcp(backend.endpoint, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "agentchef-serena-pool", version: "0.1.0" } } }, undefined, { timeoutMs: HANDSHAKE_TIMEOUT_MS });
        const sessionId = initialized.sessionId;
        if (!sessionId) throw new Error("Serena did not return an MCP session id.");
        await postMcp(backend.endpoint, { jsonrpc: "2.0", method: "notifications/initialized", params: {} }, sessionId, { timeoutMs: HANDSHAKE_TIMEOUT_MS });
        // A client released during the handshake is not re-added.
        if (backend.sessions.get(clientId)?.pending === pending) backend.sessions.set(clientId, { sessionId });
        return sessionId;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    throw new Error(`Pinned Serena did not become ready: ${lastError?.message || "unknown error"}`);
  })();
  backend.sessions.set(clientId, { pending });
  try {
    return await pending;
  } catch (error) {
    backend.sessions.delete(clientId);
    throw error;
  }
}

function enqueueBackendCall(backend, operation) {
  const queued = (backend.queue || Promise.resolve()).catch(() => {}).then(operation);
  backend.queue = queued.catch(() => {});
  return queued;
}

function backendExited(backend) {
  return (backend?.child?.exitCode !== null && backend?.child?.exitCode !== undefined)
    || (backend?.child?.signalCode !== null && backend?.child?.signalCode !== undefined);
}

// reserveLoopbackPort cannot transfer its listening socket to Serena: the
// pinned upstream CLI accepts a numeric --port, not an inherited handle. If a
// competing local process wins that small handoff window, retrying once starts
// a new child with a newly reserved port without hiding persistent failures.
export async function recoverFromStartupExit(pool, projectRoot, operation) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let backend;
    try {
      backend = await pool.ensure(projectRoot);
    } catch (error) {
      if (!/exited before it became available/.test(error.message) || attempt === 1) {
        if (attempt === 1) throw new Error(`Pinned Serena exited during startup after retrying once with a fresh loopback port: ${error.message}`);
        throw error;
      }
      continue;
    }
    try {
      return await operation(backend);
    } catch (error) {
      if (!backendExited(backend)) throw error;
      await pool.discard(backend);
      if (attempt === 1) {
        throw new Error(`Pinned Serena exited during startup after retrying once with a fresh loopback port: ${error.message}`);
      }
    }
  }
  throw new Error("Pinned Serena startup retry exhausted unexpectedly.");
}

// Binds the manager to the preferred port or, when the system holds that
// port, to the next free port in the fallback sequence. Returns null when a
// manager of this profile already answers on a port that refused to bind: it
// won the race and this process is not needed.
async function bindManager(server, token) {
  const preferred = poolPort();
  let lastError = null;
  for (let step = 0; step < PORT_SCAN_LIMIT; step += 1) {
    const port = fallbackPort(preferred, step);
    lastError = await new Promise((resolve) => {
      const onError = (error) => resolve(error);
      server.once("error", onError);
      server.listen({ host: "127.0.0.1", port }, () => {
        server.removeListener("error", onError);
        resolve(null);
      });
    });
    if (!lastError) return port;
    if (!["EADDRINUSE", "EACCES"].includes(lastError.code)) throw lastError;
    try {
      // Giving up early on a busy machine would leave two managers running.
      const health = await requestJson({ port, pathName: "/health", token, timeoutMs: 3000 });
      if (health?.profile === MANAGER_PROFILE) return null;
    } catch { /* a reserved port, a manager of another state directory, or another service: try the next */ }
  }
  throw new Error(`no bindable port among ${PORT_SCAN_LIMIT} candidates from ${preferred} (${lastError.message})`);
}

async function runManager() {
  const token = loadOrCreateToken();
  const pool = createSerenaPool({ startBackend: launchSerena, stopBackend: stopSerena });
  let lastRequestAt = Date.now();
  let stopping = false;
  const shutdown = async (server) => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    server.close();
    // Keep-alive sockets from the bridges would keep this process, and its
    // port, alive after the pool is gone.
    server.closeAllConnections();
    clearPortRecord();
    await pool.close();
    process.exit(0);
  };
  const server = http.createServer(async (request, response) => {
    const hello = request.method === "GET" && /^\/hello\?nonce=([0-9a-f]{32})$/.exec(String(request.url || ""));
    if (hello) { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ proof: helloProof(token, request.socket.localPort, hello[1]) })); return; }
    const expected = Buffer.from(`Bearer ${token}`);
    const given = Buffer.from(String(request.headers.authorization || ""));
    const unauthorized = given.length !== expected.length || !crypto.timingSafeEqual(given, expected);
    if (unauthorized) { response.writeHead(401).end(JSON.stringify({ error: "Unauthorized." })); return; }
    lastRequestAt = Date.now();
    if (request.method === "GET" && request.url === "/health") { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, profile: MANAGER_PROFILE })); return; }
    if (request.method === "POST" && request.url === "/shutdown") {
      // The reply is flushed before the sockets are closed.
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }), () => void shutdown(server));
      return;
    }
    if (request.method === "POST" && request.url === "/release-client") {
      const chunks = [];
      try { for await (const chunk of request) chunks.push(chunk); } catch { response.destroy(); return; }
      let clientId = null;
      try { clientId = JSON.parse(Buffer.concat(chunks).toString("utf8")).clientId; } catch { /* rejected below */ }
      if (typeof clientId !== "string") { response.writeHead(400).end(JSON.stringify({ error: "Invalid release request." })); return; }
      const released = pool.releaseClient(clientId);
      // Best effort: also end the MCP session inside Serena.
      for (const { endpoint, sessionId } of released) void deleteMcpSession(endpoint, sessionId);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, released: released.length }));
      return;
    }
    if (request.method !== "POST" || request.url !== "/call-tool") { response.writeHead(404).end(JSON.stringify({ error: "Not found." })); return; }
    const chunks = [];
    try { for await (const chunk of request) chunks.push(chunk); } catch { response.destroy(); return; }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!TOOL_NAMES.includes(body.toolName) || typeof body.clientId !== "string" || typeof body.projectRoot !== "string") throw new Error("Invalid Serena pool request.");
      const forwarded = await recoverFromStartupExit(pool, body.projectRoot, (backend) => enqueueBackendCall(backend, async () => {
        const sessionId = await waitForSession(backend, body.clientId);
        try {
          return await postMcp(backend.endpoint, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: body.toolName, arguments: body.arguments || {} } }, sessionId, { timeoutMs: TOOL_CALL_TIMEOUT_MS });
        } catch (error) {
          // A hung language server would block every later call for this
          // project; the backend is dropped and the next call starts fresh.
          if (error?.code === "SERENA_CALL_TIMEOUT") await pool.discard(backend);
          throw error;
        }
      }));
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ response: forwarded.response }));
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: error.message }));
    }
  });
  const timer = setInterval(() => {
    void pool.reclaimIdle().then(() => {
      if (pool.snapshot().length === 0 && Date.now() - lastRequestAt >= 60_000) void shutdown(server);
    }).catch((error) => process.stderr.write(`Serena pool idle reclaim failed: ${error.message}
`));
  }, 60_000);
  timer.unref();
  let port;
  try {
    port = await bindManager(server, token);
  } catch (error) {
    process.stderr.write(`Serena pool manager could not listen: ${error.message}\n`);
    await pool.close();
    process.exit(1);
  }
  if (port === null) {
    await pool.close();
    process.exit(0);
  }
  writePortRecord(port);
  server.on("error", (error) => {
    process.stderr.write(`Serena pool manager failed on port ${port}: ${error.message}\n`);
    clearPortRecord();
    void pool.close().finally(() => process.exit(1));
  });
  process.once("SIGTERM", () => void shutdown(server));
  process.once("SIGINT", () => void shutdown(server));
}

if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch { return false; } })()) {
  const mode = process.argv[2];
  if (mode === "manager") void runManager();
  else if (mode === "bridge") void runBridge().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
  else { process.stderr.write("Usage: node serena-pool.mjs bridge|manager\n"); process.exitCode = 2; }
}

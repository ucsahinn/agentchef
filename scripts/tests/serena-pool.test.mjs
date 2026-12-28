import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempDir } from "./fixtures/temp-dir.mjs";

const moduleUrl = new URL("../../templates/codex/serena-pool.mjs", import.meta.url);

function waitFor(condition, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      if (condition()) { clearInterval(timer); resolve(); }
      else if (Date.now() >= deadline) { clearInterval(timer); reject(new Error("Timed out waiting for Serena pool bridge.")); }
    }, 20);
  });
}

function managerRequest(port, token, pathName, method = pathName === "/health" ? "GET" : "POST") {
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: "127.0.0.1", port, path: pathName, method, timeout: 2000, headers: { authorization: `Bearer ${token}` } }, (response) => {
      response.resume();
      response.on("end", () => response.statusCode === 200 ? resolve() : reject(new Error(`Manager returned ${response.statusCode}.`)));
    });
    request.once("timeout", () => request.destroy(new Error(`Manager on ${port} did not answer ${pathName}.`)));
    request.once("error", reject);
    request.end();
  });
}

function listenLoopback() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => resolve({ server, port: server.address().port }));
  });
}

test("project-keyed Serena pool coalesces same-project starts and separates worktrees", async () => {
  const { createSerenaPool } = await import(moduleUrl.href);
  const sandbox = tempDir("serena-pool-");
  const project = path.join(sandbox, "project");
  const worktree = path.join(sandbox, "project-worktree");
  fs.mkdirSync(project);
  fs.mkdirSync(worktree);

  let starts = 0;
  const pool = createSerenaPool({
    resolveProjectRoot: (candidate) => path.resolve(candidate),
    startBackend: async (root) => ({ id: ++starts, root }),
    stopBackend: async () => {}
  });

  const sameProject = await Promise.all(Array.from({ length: 10 }, () => pool.ensure(project)));
  const otherProject = await pool.ensure(worktree);

  assert.equal(starts, 2);
  assert.equal(new Set(sameProject.map((entry) => entry.id)).size, 1);
  assert.notEqual(sameProject[0].key, otherProject.key);
  assert.equal(pool.snapshot().length, 2);
});

test("project-keyed Serena pool reclaims only its idle child after the configured TTL", async () => {
  const { createSerenaPool } = await import(moduleUrl.href);
  const sandbox = tempDir("serena-pool-idle-");
  const project = path.join(sandbox, "project");
  fs.mkdirSync(project);
  const stopped = [];
  let now = 0;
  const pool = createSerenaPool({
    clock: () => now,
    idleTtlMs: 100,
    resolveProjectRoot: (candidate) => path.resolve(candidate),
    startBackend: async (root) => ({ root, pid: 123 }),
    stopBackend: async (backend) => stopped.push(backend)
  });

  await pool.ensure(project);
  now = 99;
  assert.deepEqual(await pool.reclaimIdle(), []);
  now = 100;
  const reclaimed = await pool.reclaimIdle();

  assert.equal(reclaimed.length, 1);
  assert.equal(stopped.length, 1);
  assert.equal(pool.snapshot().length, 0);
});

test("project-keyed Serena pool evicts a backend that exits before the next request", async () => {
  const { createSerenaPool } = await import(moduleUrl.href);
  const sandbox = tempDir("serena-pool-exit-");
  const project = path.join(sandbox, "project");
  fs.mkdirSync(project);
  let starts = 0;
  const firstChild = new EventEmitter();
  const pool = createSerenaPool({
    resolveProjectRoot: (candidate) => path.resolve(candidate),
    startBackend: async () => ({ id: ++starts, child: starts === 1 ? firstChild : new EventEmitter() }),
    stopBackend: async () => {}
  });

  assert.equal((await pool.ensure(project)).id, 1);
  firstChild.emit("exit", 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pool.snapshot().length, 0);
  assert.equal((await pool.ensure(project)).id, 2);
});

test("project-keyed Serena pool refuses a backend that already exited during startup", async () => {
  const { createSerenaPool } = await import(moduleUrl.href);
  for (const childState of [{ exitCode: 1, signalCode: null }, { exitCode: null, signalCode: "SIGTERM" }]) {
    const sandbox = tempDir("serena-pool-startup-exit-");
    const project = path.join(sandbox, "project");
    fs.mkdirSync(project);
    const exitedChild = Object.assign(new EventEmitter(), childState);
    const pool = createSerenaPool({
      resolveProjectRoot: (candidate) => path.resolve(candidate),
      startBackend: async () => ({ child: exitedChild }),
      stopBackend: async () => {}
    });

    await assert.rejects(pool.ensure(project), /exited before it became available/);
    assert.equal(pool.snapshot().length, 0);
  }
});

test("a failed Serena child is rejected immediately instead of consuming the readiness budget", async () => {
  const { waitForSession } = await import(moduleUrl.href);
  const child = Object.assign(new EventEmitter(), { exitCode: 1, signalCode: null });
  const startedAt = Date.now();

  await assert.rejects(
    waitForSession({ child, endpoint: "http://127.0.0.1:1/mcp", sessions: new Map() }, "client-1"),
    /exited before it became ready/
  );
  assert.ok(Date.now() - startedAt < 1000);
});

test("a Serena child that loses its reserved port is restarted once with a fresh backend", async () => {
  const { createSerenaPool, recoverFromStartupExit } = await import(moduleUrl.href);
  const sandbox = tempDir("serena-pool-port-collision-");
  const project = path.join(sandbox, "project");
  fs.mkdirSync(project);
  const collidedChild = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  const healthyChild = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  const blocker = await listenLoopback();
  let starts = 0;
  const stopped = [];
  const pool = createSerenaPool({
    resolveProjectRoot: (candidate) => path.resolve(candidate),
    startBackend: async () => ({ child: ++starts === 1 ? collidedChild : healthyChild, port: starts === 1 ? blocker.port : 44002 }),
    stopBackend: async (backend) => stopped.push(backend)
  });

  try {
    const result = await recoverFromStartupExit(pool, project, async (backend) => {
      if (backend.child === collidedChild) {
        assert.equal(backend.port, blocker.port);
        collidedChild.exitCode = 1;
        throw new Error("Pinned Serena exited before it became ready.");
      }
      return backend.port;
    });

    assert.equal(result, 44002);
    assert.equal(starts, 2);
    assert.deepEqual(stopped.map((backend) => backend.port), [blocker.port]);
    assert.equal(pool.snapshot().length, 1);
  } finally {
    await new Promise((resolve, reject) => blocker.server.close((error) => error ? reject(error) : resolve()));
  }
});

test("a second Serena startup exit reports the bounded port-collision retry failure", async () => {
  const { createSerenaPool, recoverFromStartupExit } = await import(moduleUrl.href);
  const sandbox = tempDir("serena-pool-port-collision-failure-");
  const project = path.join(sandbox, "project");
  fs.mkdirSync(project);
  let starts = 0;
  const pool = createSerenaPool({
    resolveProjectRoot: (candidate) => path.resolve(candidate),
    startBackend: async () => ({ child: Object.assign(new EventEmitter(), { exitCode: null, signalCode: null }), port: 45000 + ++starts }),
    stopBackend: async () => {}
  });

  await assert.rejects(
    recoverFromStartupExit(pool, project, async (backend) => {
      backend.child.exitCode = 1;
      throw new Error("Pinned Serena exited before it became ready.");
    }),
    /after retrying once with a fresh loopback port/
  );
  assert.equal(starts, 2);
  assert.equal(pool.snapshot().length, 0);
});

test("MCP notification acknowledgements may be empty while retaining the downstream session", async () => {
  const { parseMcpResponse } = await import(moduleUrl.href);
  assert.deepEqual(parseMcpResponse({ headers: { "mcp-session-id": "session-1", "content-type": "application/json" } }, ""), {
    sessionId: "session-1",
    response: null
  });
});

// A port the operating system handed out and released: free a moment ago.
// A random port from a fixed range was reserved by Windows on one machine
// (every port from 44787 to 48715), so the manager could never bind it.
async function freeLoopbackPort() {
  const { server, port } = await listenLoopback();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function finishBridge(bridge) {
  // The child may have exited before the assertion failed. Do not wait for a past event.
  const exited = () => bridge.exitCode != null || bridge.signalCode != null;
  if (exited()) return;
  bridge.stdin.end();
  await waitFor(exited);
}

test("bridge teardown handles early exit, signal exit and normal EOF", async () => {
  for (const state of [{ exitCode: 1 }, { signalCode: "SIGTERM" }]) {
    await finishBridge({ ...state, stdin: { end: () => assert.fail("already exited") } });
  }
  const bridge = { exitCode: null, signalCode: null, stdin: { end() { setImmediate(() => { bridge.exitCode = 0; }); } } };
  await finishBridge(bridge);
  assert.equal(bridge.exitCode, 0);
});

function startBridge(home, env = {}, script = fileURLToPath(moduleUrl)) {
  const bridge = spawn(process.execPath, [script, "bridge"], {
    cwd: home,
    env: { ...process.env, CODEX_HOME: home, ...env },
    stdio: ["pipe", "pipe", "pipe"]
  });
  const replies = [];
  let stderr = "";
  let buffer = "";
  bridge.stdout.setEncoding("utf8");
  bridge.stderr.setEncoding("utf8");
  bridge.stderr.on("data", (chunk) => { stderr += chunk; });
  bridge.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) if (line.trim()) replies.push(JSON.parse(line));
  });
  bridge.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n');
  bridge.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}\n');
  bridge.stdin.write('{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}\n');
  return { bridge, replies, stderr: () => stderr };
}

// Every port record in a scratch home: one per launch profile.
function portRecords(home) {
  const directory = path.join(home, "serena-pool");
  let names = [];
  try { names = fs.readdirSync(directory); } catch { /* no manager started */ }
  return names.filter((name) => /^port(-[0-9a-f]+)?$/.test(name))
    .map((name) => JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")));
}

function portRecord(home) {
  const records = portRecords(home);
  assert.equal(records.length, 1, `one port record, found ${records.length}`);
  return records[0];
}

// The manager outlives the test; it is stopped through the port it recorded.
// A failed shutdown must not replace the assertion that failed before it.
async function stopManager(home) {
  const records = portRecords(home);
  for (const record of records) {
    try {
      const token = fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim();
      await managerRequest(record.port, token, "/shutdown");
    } catch { /* already gone */ }
  }
  return records[0] ?? null;
}

test("stdio bridge exposes the safe tool surface without starting Serena on MCP initialization", async () => {
  const home = tempDir("serena-pool-bridge-");
  const port = await freeLoopbackPort();
  const { bridge, replies, stderr } = startBridge(home, { AGENTCHEF_SERENA_POOL_PORT: String(port) });
  try {
    await waitFor(() => replies.length === 2 && portRecords(home).length === 1, 12000).catch((error) => { throw new Error(`${error.message} stderr: ${stderr()}`); });
    assert.equal(replies[0].result.serverInfo.name, "serena-project-pool");
    assert.deepEqual(replies[1].result.tools.map((tool) => tool.name), [
      "get_current_config", "initial_instructions", "list_memories", "read_memory",
      "search_for_pattern", "find_symbol", "find_declaration", "find_implementations",
      "find_referencing_symbols", "get_symbols_overview", "get_diagnostics_for_file"
    ]);
    const record = portRecord(home);
    assert.equal(record.port, port, "a free preferred port is used as is");
  } finally {
    bridge.stdin.end();
    await stopManager(home);
  }
});

test("the manager falls back to the next port in the sequence when the preferred one cannot bind, and records it", async () => {
  const { fallbackPort } = await import(moduleUrl.href);
  const home = tempDir("serena-pool-fallback-");
  // Another process holds the preferred port, as a Windows port reservation does.
  const blocker = await listenLoopback();
  const { bridge, replies, stderr } = startBridge(home, { AGENTCHEF_SERENA_POOL_PORT: String(blocker.port) });
  try {
    await waitFor(() => replies.length === 2 && portRecords(home).length === 1, 12000).catch((error) => { throw new Error(`${error.message} stderr: ${stderr()}`); });
    assert.equal(replies[1].result.tools.length, 11, "the bridge works through the fallback port");
    const record = portRecord(home);
    assert.notEqual(record.port, blocker.port);
    const sequence = Array.from({ length: 8 }, (_, step) => fallbackPort(blocker.port, step));
    assert.ok(sequence.slice(1).includes(record.port), `recorded port ${record.port} comes from the fallback sequence ${sequence.join(", ")}`);
    assert.ok(Number.isInteger(record.pid) && typeof record.profile === "string");
    // A second bridge finds the recorded manager instead of starting another.
    const second = startBridge(home, { AGENTCHEF_SERENA_POOL_PORT: String(blocker.port) });
    try {
      await waitFor(() => second.replies.length === 2).catch((error) => { throw new Error(`${error.message} stderr: ${second.stderr()}`); });
      assert.deepEqual(portRecord(home), record, "the record is unchanged: one manager");
    } finally {
      second.bridge.stdin.end();
    }
  } finally {
    bridge.stdin.end();
    const record = await stopManager(home);
    await new Promise((resolve, reject) => blocker.server.close((error) => error ? reject(error) : resolve()));
    if (record) {
      // The record belongs to the manager that wrote it and goes with it.
      const token = fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim();
      await waitFor(() => portRecords(home).length === 0, 3000);
      await assert.rejects(managerRequest(record.port, token, "/health"));
    }
  }
});

test("two managers that start at once with an unbindable preferred port end up as one", async () => {
  const home = tempDir("serena-pool-race-");
  const blocker = await listenLoopback();
  const env = { ...process.env, CODEX_HOME: home, AGENTCHEF_SERENA_POOL_PORT: String(blocker.port) };
  // A bridge writes the token before it starts a manager.
  fs.mkdirSync(path.join(home, "serena-pool"), { recursive: true });
  fs.writeFileSync(path.join(home, "serena-pool", "token"), "a".repeat(43));
  const managers = [0, 1].map(() => spawn(process.execPath, [fileURLToPath(moduleUrl), "manager"], { cwd: home, env, stdio: "ignore" }));
  const running = () => managers.filter((manager) => manager.exitCode === null);
  try {
    await waitFor(() => running().length === 1 && portRecords(home).length === 1, 30_000);
    const record = portRecord(home);
    assert.equal(record.pid, running()[0].pid, "the record belongs to the manager that stayed");
    assert.equal(managers.find((manager) => manager.exitCode !== null).exitCode, 0, "the loser of the race leaves cleanly");
    const token = fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim();
    await managerRequest(record.port, token, "/health");
    await managerRequest(record.port, token, "/shutdown");
    await waitFor(() => portRecords(home).length === 0 && running().length === 0, 5000);
  } finally {
    await stopManager(home);
    await new Promise((resolve, reject) => blocker.server.close((error) => error ? reject(error) : resolve()));
  }
});

test("a manager leaves the port to a running one that is slow to answer", async () => {
  const { MANAGER_PROFILE } = await import(moduleUrl.href);
  const home = tempDir("serena-pool-slow-peer-");
  const token = "a".repeat(43);
  fs.mkdirSync(path.join(home, "serena-pool"), { recursive: true });
  fs.writeFileSync(path.join(home, "serena-pool", "token"), token);
  const { server, port } = await listenLoopback();
  server.on("request", (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const hello = url.pathname === "/hello";
    const body = hello
      ? { proof: crypto.createHmac("sha256", token).update(`agentchef-serena-pool-hello:${port}:${url.searchParams.get("nonce")}`).digest("hex") }
      : { ok: true, profile: MANAGER_PROFILE };
    // A busy machine: the answer takes longer than half a second.
    setTimeout(() => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body)), hello ? 1200 : 0);
  });
  const manager = spawn(process.execPath, [fileURLToPath(moduleUrl), "manager"], { cwd: home, env: { ...process.env, CODEX_HOME: home, AGENTCHEF_SERENA_POOL_PORT: String(port) }, stdio: "ignore" });
  try {
    await waitFor(() => manager.exitCode !== null || portRecords(home).length > 0, 20_000);
    assert.equal(portRecords(home).length, 0, "no second manager stays");
    assert.equal(manager.exitCode, 0);
  } finally {
    await stopManager(home);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the status probe reports the preferred port, whether it binds, and the manager's fallback port", async () => {
  const { probeSerenaPool } = await import(new URL("../lib/serena-pool-probe.mjs", import.meta.url).href);
  const probeFile = fileURLToPath(new URL("../lib/serena-pool-probe.mjs", import.meta.url));
  const home = tempDir("serena-pool-probe-");
  // The probe reads the bridge installed in the home; an identical copy has the manager's profile.
  fs.copyFileSync(fileURLToPath(moduleUrl), path.join(home, "serena-pool.mjs"));
  const probe = (env) => {
    const run = spawnSync(process.execPath, [probeFile, "--codex-home", home], { encoding: "utf8", env: { ...process.env, CODEX_HOME: home, ...env } });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  };
  const blocker = await listenLoopback();
  const env = { AGENTCHEF_SERENA_POOL_PORT: String(blocker.port) };
  try {
    const idle = probe(env);
    assert.deepEqual([idle.inspected, idle.preferredPort, idle.preferredPortState, idle.recordedPort, idle.manager, idle.fallback], [true, blocker.port, "in_use", null, { port: null, state: "none" }, true]);
    const free = probe({ AGENTCHEF_SERENA_POOL_PORT: String(await freeLoopbackPort()) });
    assert.equal(free.preferredPortState, "free");

    const { bridge, replies, stderr } = startBridge(home, env);
    try {
      await waitFor(() => replies.length === 2 && portRecords(home).length === 1, 12000).catch((error) => { throw new Error(`${error.message} stderr: ${stderr()}`); });
      const running = probe(env);
      assert.equal(running.preferredPortState, "in_use");
      assert.notEqual(running.recordedPort, blocker.port);
      assert.deepEqual(running.manager, { port: running.recordedPort, state: "current" });
      assert.ok(!JSON.stringify(running).includes(fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim()), "the token never appears in the report");
    } finally {
      bridge.stdin.end();
      await stopManager(home);
    }
    assert.equal((await probeSerenaPool({ codexHome: tempDir("serena-pool-probe-empty-") })).inspected, false, "a home without the bridge is not inspected");
  } finally {
    await new Promise((resolve, reject) => blocker.server.close((error) => error ? reject(error) : resolve()));
  }
});

test("the fallback sequence is deterministic, stays in the user port range, and leaves a blocked 4000-port range quickly", async () => {
  const { fallbackPort } = await import(moduleUrl.href);
  assert.equal(fallbackPort(44923, 0), 44923, "the preferred port comes first");
  for (const preferred of [1024, 44923, 65535]) {
    const seen = new Set();
    for (let step = 0; step < 256; step += 1) {
      const port = fallbackPort(preferred, step);
      assert.ok(port >= 1024 && port <= 65535, `${port} is a user port`);
      seen.add(port);
    }
    assert.equal(seen.size, 256, "no candidate repeats");
  }
  // Measured dead block on a Windows 11 machine: 44787 to 48715.
  const escape = Array.from({ length: 256 }, (_, step) => fallbackPort(44923, step)).findIndex((port) => port < 44787 || port > 48715);
  assert.ok(escape > 0 && escape <= 5, `leaves the block in ${escape} steps`);
});

test("a tool call is answered with the client's own request id", async () => {
  // The backend's response carries the id of the pool's request to Serena
  // (always 2); spreading it over the client's id answered every call as id 2,
  // so a client waited out the tool timeout for any other id.
  const home = tempDir("serena-pool-call-id-");
  const port = await freeLoopbackPort();
  const source = fs.readFileSync(fileURLToPath(moduleUrl), "utf8");
  const constant = (name) => {
    const start = source.indexOf(`const ${name} = "`) + `const ${name} = "`.length;
    return source.slice(start, source.indexOf('"', start));
  };
  const crypto = await import("node:crypto");
  const profile = `${constant("SERENA_SOURCE")}:${constant("READ_ONLY_MODE_VERSION")}:${crypto.createHash("sha256").update(fs.readFileSync(fileURLToPath(moduleUrl))).digest("hex").slice(0, 16)}`;
  const token = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.join(home, "serena-pool"), { recursive: true });
  fs.writeFileSync(path.join(home, "serena-pool", "token"), `${token}
`);
  const fakeManager = http.createServer((request, response) => {
    if (request.url.startsWith("/hello?nonce=")) {
      const nonce = new URL(request.url, "http://127.0.0.1").searchParams.get("nonce");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ proof: crypto.createHmac("sha256", token).update(`${constant("HELLO_LABEL")}${port}:${nonce}`).digest("hex") }));
      return;
    }
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url === "/health") response.end(JSON.stringify({ ok: true, profile }));
      else if (request.url === "/call-tool") response.end(JSON.stringify({ response: { jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: `called ${JSON.parse(body).toolName}` }] } } }));
      else response.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => fakeManager.listen(port, "127.0.0.1", resolve));
  const bridge = spawn(process.execPath, [fileURLToPath(moduleUrl), "bridge"], {
    cwd: home,
    env: { ...process.env, CODEX_HOME: home, AGENTCHEF_SERENA_POOL_PORT: String(port) },
    stdio: ["pipe", "pipe", "pipe"]
  });
  const replies = [];
  let buffer = "";
  bridge.stdout.setEncoding("utf8");
  bridge.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) if (line.trim()) replies.push(JSON.parse(line));
  });
  try {
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "find_symbol", arguments: { name_path_pattern: "x" } } })}\n`);
    await waitFor(() => replies.some((reply) => reply.result?.content));
    const call = replies.find((reply) => reply.result?.content);
    assert.equal(call.id, 7, "the reply carries the id the client sent");
    assert.equal(call.result.content[0].text, "called find_symbol");
  } finally {
    try {
      await finishBridge(bridge);
    } finally {
      await new Promise((resolve) => fakeManager.close(resolve));
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
});

test("the pooled Serena backend starts in a read-only mode that removes every writing tool", () => {
  const source = fs.readFileSync(fileURLToPath(moduleUrl), "utf8");
  const list = (name) => {
    const start = source.indexOf(`const ${name} = [`);
    const end = source.indexOf("];", start);
    return [...source.slice(start, end).matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  };
  const exposed = list("TOOL_NAMES");
  const excluded = list("WRITE_CAPABLE_TOOLS");
  // Measured on the pinned build: a direct loopback client reached these.
  for (const name of ["replace_symbol_body", "insert_after_symbol", "insert_before_symbol", "rename_symbol", "safe_delete_symbol", "write_memory", "delete_memory", "rename_memory", "edit_memory", "switch_modes"]) {
    assert.ok(excluded.includes(name), `${name} must be excluded`);
  }
  assert.deepEqual(exposed.filter((name) => excluded.includes(name)), [], "an exposed read tool must never be excluded");
  assert.match(source, /"--context", "codex", "--add-mode", readOnlyModePath\(\)/);
  // A manager started by an older file must be replaced, or this never applies.
  assert.match(source, /JSON\.stringify\(\{ ok: true, profile: MANAGER_PROFILE \}\)/);
  assert.match(source, /health\.profile === MANAGER_PROFILE\) return/);
  // A code-only change to the manager must also change the profile.
  assert.match(source, /const MANAGER_PROFILE = `[^`]*createHash\("sha256"\)\.update\(fs\.readFileSync\(fileURLToPath\(import\.meta\.url\)\)\)/);
  assert.ok(!source.includes('pathName: "/shutdown"'), "a bridge never stops a manager: another profile's sessions may be using it");
});

test("a disconnecting bridge releases its Serena sessions on every backend and only its own", async () => {
  const { createSerenaPool } = await import(moduleUrl.href);
  const pool = createSerenaPool({
    resolveProjectRoot: (candidate) => candidate,
    startBackend: async (root) => ({ root, endpoint: `http://127.0.0.1:1/${root}`, sessions: new Map() }),
    stopBackend: async () => {}
  });
  const first = await pool.ensure("project-a");
  const second = await pool.ensure("project-b");
  first.sessions.set("client-1", { sessionId: "s-a1" });
  second.sessions.set("client-1", { sessionId: "s-b1" });
  first.sessions.set("client-2", { sessionId: "s-a2" });

  const released = pool.releaseClient("client-1");
  assert.deepEqual(released.map((item) => item.sessionId).sort(), ["s-a1", "s-b1"]);
  assert.equal(first.sessions.has("client-1"), false);
  assert.equal(second.sessions.has("client-1"), false);
  assert.equal(first.sessions.get("client-2").sessionId, "s-a2", "another client's session is kept");
  assert.deepEqual(pool.releaseClient("client-1"), [], "releasing twice is a no-op");
});

test("processes that run a bare command from a project folder turn off the Windows working-directory lookup", () => {
  // Measured: without the variable in the spawning process, Windows ran a
  // uvx.exe / git.exe placed in the child's working directory instead of the
  // one on PATH; setting it only in the child's env did not help.
  const repo = fileURLToPath(new URL("../../", import.meta.url));
  for (const relative of ["templates/codex/serena-pool.mjs", "templates/git/pre-commit", "scripts/install-pinned-skill.mjs"]) {
    const source = fs.readFileSync(path.join(repo, relative), "utf8");
    assert.match(source, /if \(process\.platform === "win32"\) process\.env\.NoDefaultCurrentDirectoryInExePath = "1";/, relative);
  }
  const pool = fs.readFileSync(path.join(repo, "templates/codex/serena-pool.mjs"), "utf8");
  assert.ok(pool.indexOf("NoDefaultCurrentDirectoryInExePath") < pool.indexOf('spawn("uvx"'), "set before the backend is spawned");
  assert.ok(!/"activate_project"/.test(pool.slice(pool.indexOf("const TOOL_NAMES"), pool.indexOf("];", pool.indexOf("const TOOL_NAMES")))), "the bridge does not expose activate_project");
});

test("identical pool copies share one manager port and different copies get their own", async () => {
  // With one fixed port the Codex and Claude copies of different versions kept
  // replacing each other's manager, stopping the other side's backends.
  const dir = tempDir("serena-pool-port-");
  const source = fs.readFileSync(fileURLToPath(moduleUrl), "utf8");
  const copy = (name, text) => {
    const target = path.join(dir, name);
    fs.writeFileSync(target, text);
    return target;
  };
  const env = { ...process.env };
  delete env.AGENTCHEF_SERENA_POOL_PORT;
  delete env.CODEX_CHEF_SERENA_POOL_PORT;
  const portOf = (file) => {
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", `import(${JSON.stringify(pathToFileURL(file).href)}).then((m) => console.log(m.poolPort()))`], { encoding: "utf8", env });
    assert.equal(run.status, 0, run.stderr);
    return Number(run.stdout.trim());
  };
  try {
    const codexCopy = portOf(copy("codex-copy.mjs", source));
    const claudeCopy = portOf(copy("claude-copy.mjs", source));
    const olderCopy = portOf(copy("older-copy.mjs", `${source}\n// an older release\n`));
    assert.equal(codexCopy, claudeCopy, "identical copies share one manager");
    assert.notEqual(codexCopy, olderCopy, "a different copy gets its own port");
    for (const port of [codexCopy, olderCopy]) assert.ok(port >= 44787 && port < 44987);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("managers with different state directories get different ports", () => {
  const env = { ...process.env };
  delete env.AGENTCHEF_SERENA_POOL_PORT;
  delete env.CODEX_CHEF_SERENA_POOL_PORT;
  const portFor = (codexHome) => {
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", `import(${JSON.stringify(moduleUrl.href)}).then((m) => console.log(m.poolPort()))`], { encoding: "utf8", env: { ...env, CODEX_HOME: codexHome } });
    assert.equal(run.status, 0, run.stderr);
    return Number(run.stdout.trim());
  };
  const base = tempDir("serena-pool-home-");
  try {
    const first = portFor(path.join(base, "one"));
    assert.equal(portFor(path.join(base, "one")), first, "the same state directory shares a manager");
    // The token lives in the state directory; another directory cannot
    // authenticate this manager, so it must not land on its port.
    const others = ["two", "three", "four"].map((name) => portFor(path.join(base, name)));
    assert.ok(others.some((port) => port !== first), "another state directory gets its own port");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("the bridge uses the repository root, an explicit project root, and ignores an unsubstituted variable", async () => {
  const { resolveBridgeProjectRoot } = await import(moduleUrl.href);
  const base = tempDir("serena-pool-root-");
  try {
    const repo = path.join(base, "repo");
    const sub = path.join(repo, "packages", "app");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(resolveBridgeProjectRoot([], sub), repo, "a session in a subfolder shares the repository backend");
    assert.equal(resolveBridgeProjectRoot(["--project-root", base], sub), path.resolve(base), "an explicit root wins");
    assert.equal(resolveBridgeProjectRoot(["--project-root", "${CLAUDE_PROJECT_DIR}"], sub), repo, "a variable Claude did not substitute is ignored");
    const loose = path.join(base, "loose");
    fs.mkdirSync(loose);
    assert.equal(resolveBridgeProjectRoot([], loose, base), path.resolve(loose), "no marker below the home: the working directory");
    // A marker in the home itself (a dotfiles repository) is never the project.
    fs.mkdirSync(path.join(base, ".git"));
    assert.equal(resolveBridgeProjectRoot([], loose, base), path.resolve(loose), "the home is never the project");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("a Serena tool call that hangs times out instead of holding the queue", async () => {
  const { postMcp } = await import(moduleUrl.href);
  const server = http.createServer(() => { /* never answers */ });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/mcp`;
    await assert.rejects(
      postMcp(endpoint, { jsonrpc: "2.0", id: 2, method: "tools/call", params: {} }, "session", { timeoutMs: 200 }),
      (error) => error.code === "SERENA_CALL_TIMEOUT"
    );
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("copies with different launch profiles never stop each other's manager", async () => {
  // Reproduced: the shared port record led the second copy to the first copy's
  // manager, which it shut down, killing that side's live backends.
  const home = tempDir("serena-pool-two-profiles-");
  const source = fs.readFileSync(fileURLToPath(moduleUrl), "utf8");
  const otherCopy = path.join(home, "other-copy.mjs");
  fs.writeFileSync(otherCopy, `${source}\n// another release\n`);
  const env = { AGENTCHEF_SERENA_POOL_PORT: String(await freeLoopbackPort()) };
  const bridges = [];
  const open = async (script) => {
    const entry = { ...startBridge(home, env, script), script };
    bridges.push(entry);
    await waitFor(() => entry.replies.length === 2 && portRecords(home).length >= new Set(bridges.map((item) => item.script)).size, 12000).catch((error) => { throw new Error(`${error.message} stderr: ${entry.stderr()}`); });
  };
  let records = [];
  try {
    await open();
    const [first] = portRecords(home);
    const token = fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim();
    await open(otherCopy);
    await managerRequest(first.port, token, "/health");
    records = portRecords(home);
    assert.equal(records.length, 2, "one record per profile");
    assert.equal(new Set(records.map((record) => record.port)).size, 2);
    // Another session of either copy reuses its own manager.
    await open();
    await open(otherCopy);
    const byPort = (list) => [...list].sort((left, right) => left.port - right.port);
    assert.deepEqual(byPort(portRecords(home)), byPort(records), "no manager was replaced or added");
  } finally {
    for (const { bridge } of bridges) await finishBridge(bridge);
    records = portRecords(home);
    await stopManager(home);
  }
  await waitFor(() => portRecords(home).length === 0, 3000);
  const token = fs.readFileSync(path.join(home, "serena-pool", "token"), "utf8").trim();
  for (const record of records) await assert.rejects(managerRequest(record.port, token, "/health"), "no manager is left behind");
});

// A scripted manager and one bridge calling one tool through it. The bridge
// runs a copy of the pool with a 500 ms call timeout; nothing starts Serena.
async function callThroughFakeManager({ onHello = () => true, onCall }) {
  const crypto = await import("node:crypto");
  const home = tempDir("serena-pool-retry-");
  const source = fs.readFileSync(fileURLToPath(moduleUrl), "utf8")
    .replace(/const BRIDGE_CALL_TIMEOUT_MS = [^;]+;/, "const BRIDGE_CALL_TIMEOUT_MS = 500;");
  const script = path.join(home, "short-timeout.mjs");
  fs.writeFileSync(script, source);
  const { MANAGER_PROFILE } = await import(pathToFileURL(script).href);
  const token = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.join(home, "serena-pool"), { recursive: true });
  fs.writeFileSync(path.join(home, "serena-pool", "token"), token);
  const seen = { hellos: 0, calls: 0 };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const reply = (body) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === "/hello") {
      if (!onHello(++seen.hellos)) { request.socket.destroy(); return; }
      reply({ proof: crypto.createHmac("sha256", token).update(`agentchef-serena-pool-hello:${request.socket.localPort}:${url.searchParams.get("nonce")}`).digest("hex") });
      return;
    }
    request.resume();
    request.on("end", () => {
      if (url.pathname === "/health") reply({ ok: true, profile: MANAGER_PROFILE });
      else if (url.pathname === "/call-tool") onCall(++seen.calls, { request, reply });
      else reply({ ok: true });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const entry = startBridge(home, { AGENTCHEF_SERENA_POOL_PORT: String(server.address().port) }, script);
  try {
    await waitFor(() => entry.replies.length === 2);
    entry.bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "find_symbol", arguments: {} } })}\n`);
    await waitFor(() => entry.replies.some((message) => message.id === 7));
    return { reply: entry.replies.find((message) => message.id === 7), seen };
  } finally {
    try {
      await finishBridge(entry.bridge);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

test("a tool call that times out after reaching the manager is not sent again", async () => {
  const { reply, seen } = await callThroughFakeManager({ onCall: () => { /* slow or queued: no answer */ } });
  assert.equal(seen.calls, 1);
  assert.match(reply.error.data.reason, /timed out/);
});

test("a tool call whose connection drops after delivery is not sent again", async () => {
  const { reply, seen } = await callThroughFakeManager({ onCall: (_count, { request }) => request.socket.destroy() });
  assert.equal(seen.calls, 1);
  assert.ok(reply.error);
});

test("a tool call that never left the bridge is still retried", async () => {
  // Hello 1 is the startup health check; hello 2 precedes the first attempt.
  const { reply, seen } = await callThroughFakeManager({
    onHello: (count) => count !== 2,
    onCall: (_count, { reply: answer }) => answer({ response: { result: { content: [] } } })
  });
  assert.equal(seen.calls, 1);
  assert.ok(reply.result, JSON.stringify(reply));
});

test("the bridge refuses to index the whole home folder, and names the reason", async () => {
  const home = tempDir("serena-pool-home-root-");
  const bridge = spawn(process.execPath, [fileURLToPath(moduleUrl), "bridge", "--project-root", os.homedir()], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, CODEX_HOME: home, AGENTCHEF_SERENA_POOL_PORT: String(await freeLoopbackPort()) } });
  let out = "";
  bridge.stdout.on("data", (chunk) => { out += chunk; });
  try {
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_current_config", arguments: {} } })}\n`);
    await waitFor(() => out.includes("\n"), 12000);
    assert.match(JSON.parse(out).error.message, /home folder/);
    await waitFor(() => portRecords(home).length === 1, 12000);
  } finally {
    bridge.stdin.end();
    await stopManager(home);
  }
});

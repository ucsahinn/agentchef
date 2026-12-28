#!/usr/bin/env node
import process from "node:process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const DEFAULT_ORPHAN_GRACE_MS = 60_000;
const DEFAULT_SESSION_END_DELAY_MS = 45_000;
const MAX_BUFFER = 16 * 1024 * 1024;
const SESSION_STATE_ROOT = path.join(os.tmpdir(), "agentchef-session-end");
const SESSION_OUTCOME_ROOT = path.join(SESSION_STATE_ROOT, "outcomes");
const SESSION_OUTCOME_LIMIT = 50;

// Server name, pinned-package name, and the bin names npx starts it under.
const MCP_PACKAGES = [
  ["chrome-devtools", "chrome-devtools-mcp", ["chrome-devtools-mcp"]],
  ["codebase-memory", "codebase-memory-mcp", ["codebase-memory-mcp"]],
  ["context7", "@upstash/context7-mcp", ["context7-mcp"]],
  ["sequential-thinking", "@modelcontextprotocol/server-sequential-thinking", ["mcp-server-sequential-thinking"]],
  ["playwright", "@playwright/mcp", ["playwright-mcp", "mcp-server-playwright"]]
];
// Options that may sit between npx and the package. Any other option means the
// package position is not known, so the process is not recognized.
const NPX_FLAGS = new Set(["-y", "--yes", "-q", "--quiet", "--prefer-offline", "--prefer-online", "--"]);
const UV_VALUE_FLAGS = new Set(["--from", "--with", "--python", "-p", "--directory", "--project", "--index-url", "--cache-dir"]);
const INIT_NAMES = new Set(["init", "systemd", "launchd"]);

const CODEX_LAUNCHER_PATTERN = /@openai[\\/]+codex[\\/]+bin[\\/]+codex\.js/i;
// A Claude Code session parents MCP servers exactly like a Codex session does.
// Native installs run claude(.exe); npm installs run node on the CLI entry.
const CLAUDE_LAUNCHER_PATTERN = /@anthropic-ai[\\/]+claude-code[\\/]|claude-code[\\/]+cli\.(?:m?js)/i;
const CONTROL_PATTERN = /codex-chef-control|control-mcp/i;
const BRIDGE_PROCESS_NAMES = new Set([
  "cmd",
  "node",
  "npm",
  "npx",
  "python",
  "python3",
  "serena",
  "sh",
  "bash",
  "uv",
  "uvx"
]);
const RUNTIME_NAMES = new Map([
  ["node", "node"],
  ["python", "python"],
  ["python3", "python"],
  ["serena", "serena"],
  ["uvx", "uvx"]
]);

function normalizeName(value) {
  return String(value || "").split(/[\\/]/).pop().replace(/\.(?:exe|cmd|bat)$/i, "").toLowerCase();
}

function safeCollectionError(error) {
  const message = String(error?.message || error || "");
  if (/access.+denied|permission|unauthori[sz]ed|privilege/i.test(message)) {
    return "Detailed process metadata access was denied.";
  }
  if (/timed?\s*out|timeout/i.test(message)) {
    return "Detailed process metadata collection timed out.";
  }
  return "Detailed process metadata collection failed.";
}

function normalizeCreatedAt(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  const text = String(value || "").trim();
  const dotNetDate = text.match(/^\/Date\((\d+)(?:[+-]\d+)?\)\/$/);
  const timestamp = dotNetDate ? Number(dotNetDate[1]) : Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function sameProcessIdentity(left, right) {
  return Number(left?.pid) === Number(right?.pid)
    && Boolean(left?.createdAt)
    && left.createdAt === right?.createdAt;
}

function tokenize(text) {
  const tokens = [];
  for (const match of String(text || "").matchAll(/(?:\\"|"(?:\\"|[^"])*"?|[^\s"])+/g)) {
    tokens.push(match[0].replace(/\\"|"/g, (quote) => (quote === "\"" ? "" : "\"")));
  }
  return tokens;
}

function packageServer(spec) {
  const value = String(spec || "").toLowerCase();
  const found = MCP_PACKAGES.find(([, name]) => value === name
    || (value.startsWith(`${name}@`) && /^[\w.^~*+-]+$/.test(value.slice(name.length + 1))));
  return found ? found[0] : null;
}

// A script that lives inside the installed package, or its node_modules/.bin link.
function scriptServer(script) {
  const file = path.posix.normalize(String(script || "").replace(/\\/g, "/")).toLowerCase();
  const found = MCP_PACKAGES.find(([, name, bins]) => `/${file}`.includes(`/node_modules/${name}/`)
    || bins.some((bin) => `/${file}`.replace(/\.(?:cmd|js)$/, "").endsWith(`/node_modules/.bin/${bin}`)));
  return found ? found[0] : null;
}

function npxServer(args) {
  const spec = args.find((arg) => !NPX_FLAGS.has(arg));
  return packageServer(spec);
}

function serenaServer(command, args) {
  const name = normalizeName(command);
  if (name === "serena-mcp-server") return "serena";
  return /^serena(?:-script\.py|\.py)?$/.test(name) && args[0] === "start-mcp-server" ? "serena" : null;
}

// What a shell was asked to run, or what npx runs: a command and its arguments.
function commandServer([command, ...args]) {
  if (!command) return null;
  const name = normalizeName(command);
  if (name === "npx") return npxServer(args);
  if (name === "npm") return args[0] === "exec" ? npxServer(args.slice(1)) : null;
  if (/[\\/]/.test(command)) return scriptServer(command) || serenaServer(command, args);
  const found = MCP_PACKAGES.find(([, , bins]) => bins.includes(name));
  return found ? found[0] : serenaServer(command, args);
}

// A shell command counts only when it is that one command. The single prefix
// allowed is the cache variable the bundled codebase-memory launcher sets.
function shellServer(script) {
  const command = String(script || "").trim()
    .replace(/^set\s+npm_config_cache=[^&|<>]*&&\s*/i, "")
    .replace(/^npm_config_cache=(?:"[^"]*"|\S+)\s+/, "")
    .replace(/^exec\s+/, "");
  if (/[&|<>;\n]/.test(command.replace(/"[^"]*"/g, "\"\""))) return null;
  return commandServer(tokenize(command));
}

function nodeServer(args) {
  let index = 0;
  for (; index < args.length && args[index].startsWith("-"); index += 1) {
    if (/^(?:-e|-p|-c|--eval|--print|--check|--test)$/.test(args[index])) return null;
    if (/^(?:-r|--require|--import|--loader)$/.test(args[index])) index += 1;
  }
  const [script, ...rest] = args.slice(index);
  if (!script) return null;
  const file = script.replace(/\\/g, "/").toLowerCase();
  if (file.endsWith("/scripts/mcp-launch.mjs")) return packageServer(rest[0]);
  if (file.endsWith("/npm/bin/npx-cli.js")) return npxServer(rest);
  if (file.endsWith("/npm/bin/npm-cli.js")) return rest[0] === "exec" ? npxServer(rest.slice(1)) : null;
  return scriptServer(script);
}

function pythonServer(args) {
  let index = 0;
  for (; index < args.length && args[index].startsWith("-"); index += 1) {
    if (args[index] === "-c") return null;
    if (args[index] === "-m") {
      const module = args[index + 1];
      if (module === "serena.mcp_server") return "serena";
      return /^serena(?:\.cli)?$/.test(module || "") && args[index + 2] === "start-mcp-server" ? "serena" : null;
    }
    if (args[index] === "-X" || args[index] === "-W") index += 1;
  }
  return args[index] ? serenaServer(args[index], args.slice(index + 1)) : null;
}

function uvServer(executable, args) {
  let index = 0;
  if (executable === "uv") {
    if (args[0] === "run") index = 1;
    else if (args[0] === "tool" && (args[1] === "run" || args[1] === "uvx")) index = 2;
    else return null;
  }
  for (; index < args.length && args[index].startsWith("-"); index += 1) {
    if (UV_VALUE_FLAGS.has(args[index])) index += 1;
  }
  return args[index] ? serenaServer(args[index], args.slice(index + 1)) : null;
}

// The server a process runs, judged only by its executable and the script,
// module, or package argument it was launched with. A server name anywhere else
// on the command line (an open file, a build flag) means nothing.
function mcpServerFor(processEntry) {
  let commandLine = String(processEntry?.commandLine || "").trim();
  const image = String(processEntry?.name || "");
  // npm renames its process to "npm exec <package>"; ps then repeats the title.
  if (normalizeName(image) === "npm" && commandLine.includes("npm exec ")) {
    commandLine = commandLine.slice(commandLine.lastIndexOf("npm exec "));
  }
  // Windows reports the real image name. Its path may be unquoted and contain spaces.
  const isWindowsImage = /\.exe$/i.test(image);
  const stem = isWindowsImage ? image.slice(0, -4).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : null;
  const head = (stem && commandLine.match(new RegExp(`^(?:[A-Za-z]:[^"]*?[\\\\/])?${stem}(?:\\.exe)?(?=\\s|$)`, "i")))
    || commandLine.match(/^(?:"[^"]*"|\S+)/);
  if (!head) return null;
  const executable = normalizeName(isWindowsImage ? image : head[0].replace(/"/g, ""));
  const tail = commandLine.slice(head[0].length).trim();
  const args = tokenize(tail);
  if (executable === "node") return nodeServer(args);
  if (executable === "npx" || executable === "npm") return commandServer([executable, ...args]);
  if (executable === "cmd") {
    const match = /^(?:\/[dsqa]\s+|\/[evf]:(?:on|off)\s+)*\/c\s*(.*)$/is.exec(tail);
    if (!match) return null;
    return shellServer(match[1].startsWith("\"") && match[1].endsWith("\"") ? match[1].slice(1, -1) : match[1]);
  }
  if (executable === "sh" || executable === "bash") {
    if (!/^-l?c$/.test(args[0] || "")) return null;
    // ps drops the quotes around the script; a quoted script is one token.
    return shellServer(args.length === 2 ? args[1] : tail.slice(args[0].length));
  }
  if (/^python(?:\d+(?:\.\d+)?)?$/.test(executable)) return pythonServer(args);
  if (executable === "uv" || executable === "uvx") return uvServer(executable, args);
  if (executable === "codebase-memory-mcp") return "codebase-memory";
  return serenaServer(executable, args);
}

function isCodexProcess(processEntry) {
  const name = normalizeName(processEntry?.name);
  return name === "codex"
    || name.startsWith("codex-command-runner")
    || CODEX_LAUNCHER_PATTERN.test(String(processEntry?.commandLine || ""));
}

function isClaudeProcess(processEntry) {
  return normalizeName(processEntry?.name) === "claude"
    || CLAUDE_LAUNCHER_PATTERN.test(String(processEntry?.commandLine || ""));
}

// Either agent owns the MCP servers it starts. Ownership is what decides
// whether a tree is active, so it must know about both targets AgentChef
// installs for; otherwise one agent's live servers look orphaned to the other.
// AgentChef's Serena pool manager is detached on purpose and reclaims the
// backends it started after an idle TTL, so it owns them like a session does.
const SERENA_POOL_MANAGER_PATTERN = /serena-pool\.mjs["']?\s+manager\b/i;

function isSerenaPoolManager(processEntry) {
  return SERENA_POOL_MANAGER_PATTERN.test(String(processEntry?.commandLine || ""));
}

function isSessionOwnerProcess(processEntry) {
  return isCodexProcess(processEntry) || isClaudeProcess(processEntry) || isSerenaPoolManager(processEntry);
}

function isControlProcess(processEntry) {
  return CONTROL_PATTERN.test(String(processEntry?.commandLine || ""));
}

function normalizeProcessEntry(entry) {
  return {
    pid: Number(entry?.pid ?? entry?.ProcessId ?? 0),
    parentPid: Number(entry?.parentPid ?? entry?.ParentProcessId ?? 0),
    name: String(entry?.name ?? entry?.Name ?? ""),
    commandLine: String(entry?.commandLine ?? entry?.CommandLine ?? ""),
    createdAt: normalizeCreatedAt(entry?.createdAt ?? entry?.CreationDate),
    workingSetBytes: Number(entry?.workingSetBytes ?? entry?.WorkingSetSize ?? 0) || 0
  };
}

function normalizedSnapshot(processes) {
  return (Array.isArray(processes) ? processes : [])
    .map(normalizeProcessEntry)
    .filter((entry) => Number.isInteger(entry.pid) && entry.pid > 0);
}

function processMaps(processes) {
  const byPid = new Map(processes.map((entry) => [entry.pid, entry]));
  const children = new Map();
  for (const entry of processes) {
    if (!children.has(entry.parentPid)) children.set(entry.parentPid, []);
    children.get(entry.parentPid).push(entry);
  }
  return { byPid, children };
}

function walkAncestors(startPid, byPid) {
  const ancestors = [];
  const visited = new Set();
  let current = byPid.get(Number(startPid));
  while (current && !visited.has(current.pid)) {
    visited.add(current.pid);
    ancestors.push(current);
    current = byPid.get(current.parentPid);
  }
  return ancestors;
}

function nearestCodexAncestor(processEntry, byPid) {
  return walkAncestors(processEntry?.parentPid, byPid).find(isCodexProcess) || null;
}

function nearestSessionOwner(processEntry, byPid) {
  return walkAncestors(processEntry?.parentPid, byPid).find(isSessionOwnerProcess) || null;
}

// Both start times known and in the right order. A "parent" that started after
// its child is another process that reused the parent's pid.
function startedBefore(parent, child) {
  return Boolean(parent?.createdAt && child?.createdAt)
    && Date.parse(parent.createdAt) <= Date.parse(child.createdAt);
}

// The top of one server's own launch chain: an unbroken run of processes that
// each really run that server. Anything else above ends the chain.
function serverRoot(processEntry, server, byPid) {
  let root = processEntry;
  const visited = new Set();
  while (root && !visited.has(root.pid)) {
    visited.add(root.pid);
    const parent = byPid.get(root.parentPid);
    if (!parent || isSessionOwnerProcess(parent) || isControlProcess(parent)
      || mcpServerFor(parent) !== server || !startedBefore(parent, root)) break;
    root = parent;
  }
  return root;
}

// True only when the process that started this one is provably gone. A live
// parent of any kind, or missing evidence, means the process is still in use.
function parentEnded(processEntry, byPid) {
  if (!(processEntry?.parentPid > 0)) return false;
  const parent = byPid.get(processEntry.parentPid);
  if (!parent) return true;
  // Unix hands an orphan to the init process.
  if (parent.pid === 1 && INIT_NAMES.has(normalizeName(parent.name))) return true;
  return Boolean(parent.createdAt && processEntry.createdAt)
    && Date.parse(parent.createdAt) > Date.parse(processEntry.createdAt);
}

// A server that listens on a port serves clients that are not its children, so a
// closed terminal does not make it unused. AgentChef's own pool backends are the
// exception: their manager is their only client.
function servesNetwork(processEntry) {
  const commandLine = String(processEntry?.commandLine || "");
  if (commandLine.includes("agentchef-read-only-mode.yml")) return false;
  return /(?:^|\s)"?--(?:port|sse-port|http-port)(?:[\s="]|$)/i.test(commandLine)
    || /(?:^|\s)"?--transport"?[\s=]+"?(?!stdio\b)\w/i.test(commandLine);
}

// The processes under a root that run the same server, reached only through
// such processes.
function serverMembers(root, server, children) {
  const members = [root];
  const visited = new Set([root.pid]);
  for (let index = 0; index < members.length; index += 1) {
    for (const child of children.get(members[index].pid) || []) {
      if (visited.has(child.pid) || isSessionOwnerProcess(child) || isControlProcess(child)
        || mcpServerFor(child) !== server || !startedBefore(members[index], child)) continue;
      visited.add(child.pid);
      members.push(child);
    }
  }
  return members;
}

function descendantsOf(rootPid, children) {
  const descendants = [];
  const queue = [...(children.get(Number(rootPid)) || [])];
  const visited = new Set();
  while (queue.length > 0) {
    const entry = queue.shift();
    if (!entry || visited.has(entry.pid)) continue;
    visited.add(entry.pid);
    descendants.push(entry);
    queue.push(...(children.get(entry.pid) || []));
  }
  return descendants;
}

function instanceTreePids(rootPid, children, instanceRootPids) {
  const processIds = new Set([Number(rootPid)]);
  const queue = [...(children.get(Number(rootPid)) || [])];
  const visited = new Set();
  while (queue.length > 0) {
    const entry = queue.shift();
    if (!entry || visited.has(entry.pid)) continue;
    visited.add(entry.pid);
    if (isSessionOwnerProcess(entry) || isControlProcess(entry) || instanceRootPids.has(entry.pid)) {
      continue;
    }
    processIds.add(entry.pid);
    queue.push(...(children.get(entry.pid) || []));
  }
  return processIds;
}

function mb(bytes) {
  return Math.round((Number(bytes || 0) / 1024 / 1024) * 10) / 10;
}

function ageMs(entry, now) {
  const started = Date.parse(entry?.createdAt || "");
  return Number.isFinite(started) ? Math.max(0, now - started) : 0;
}

export function analyzeProcessSnapshot(processes, options = {}) {
  const normalized = normalizedSnapshot(processes);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const orphanGraceMs = Number.isFinite(Number(options.orphanGraceMs))
    ? Math.max(0, Number(options.orphanGraceMs))
    : DEFAULT_ORPHAN_GRACE_MS;
  const { byPid, children } = processMaps(normalized);
  const tagByPid = new Map();

  for (const entry of normalized) {
    if (isControlProcess(entry)) continue;
    const server = mcpServerFor(entry);
    if (server) tagByPid.set(entry.pid, server);
  }

  const nativeCodex = normalized.filter((entry) => normalizeName(entry.name) === "codex");
  const launchers = normalized.filter((entry) => (
    CODEX_LAUNCHER_PATTERN.test(entry.commandLine)
    && !descendantsOf(entry.pid, children).some((child) => normalizeName(child.name) === "codex")
  ));
  const sessionProcesses = [...nativeCodex, ...launchers];
  const groups = new Map();

  for (const entry of normalized) {
    const server = tagByPid.get(entry.pid);
    if (!server) continue;
    const owner = nearestSessionOwner(entry, byPid);
    const root = serverRoot(entry, server, byPid);
    const key = owner
      ? `active:${owner.pid}:${root.pid}:${server}`
      : `unowned:${root.pid}:${server}`;
    if (!groups.has(key)) {
      groups.set(key, {
        server,
        ownerPid: owner?.pid || null,
        rootPid: root.pid,
        rootCreatedAt: root.createdAt,
        taggedProcessIds: new Set(),
        processIds: new Set()
      });
    }
    groups.get(key).taggedProcessIds.add(entry.pid);
  }

  const instanceRootPids = new Set([...groups.values()].map((group) => group.rootPid));
  const relatedPids = new Set();
  for (const group of groups.values()) {
    group.processIds = instanceTreePids(group.rootPid, children, instanceRootPids);
    for (const taggedPid of group.taggedProcessIds) group.processIds.add(taggedPid);
    for (const ancestor of walkAncestors(byPid.get(group.rootPid)?.parentPid, byPid)) {
      if (isSessionOwnerProcess(ancestor) || isControlProcess(ancestor) || instanceRootPids.has(ancestor.pid)) {
        break;
      }
      if (!BRIDGE_PROCESS_NAMES.has(normalizeName(ancestor.name))) break;
      group.processIds.add(ancestor.pid);
    }
    for (const pid of group.processIds) relatedPids.add(pid);
  }

  const instanceRecords = [...groups.values()].map((group) => {
    const root = byPid.get(group.rootPid);
    const active = Boolean(group.ownerPid) || !parentEnded(root, byPid)
      || [...group.processIds].some((pid) => servesNetwork(byPid.get(pid)));
    const processIds = [...group.processIds];
    const workingSetBytes = processIds.reduce(
      (sum, pid) => sum + Number(byPid.get(pid)?.workingSetBytes || 0),
      0
    );
    const rootAgeMs = ageMs(root, now);
    const cleanupEligible = !active && Boolean(root?.createdAt) && rootAgeMs >= orphanGraceMs;
    return {
      server: group.server,
      ownerPid: group.ownerPid,
      rootPid: group.rootPid,
      startedAt: group.rootCreatedAt,
      state: active ? "active" : cleanupEligible ? "orphan" : "grace",
      cleanupEligible,
      ageSeconds: Math.floor(rootAgeMs / 1000),
      processCount: processIds.length,
      workingSetMb: mb(workingSetBytes),
      processIds
    };
  }).sort((left, right) => (
    left.server.localeCompare(right.server)
    || left.rootPid - right.rootPid
  ));
  const instances = instanceRecords.map(({ processIds, ...instance }) => instance);

  const unrelatedRuntimes = { node: 0, python: 0, serena: 0, uvx: 0 };
  for (const entry of normalized) {
    const runtime = RUNTIME_NAMES.get(normalizeName(entry.name));
    if (!runtime) continue;
    if (isSessionOwnerProcess(entry) || isControlProcess(entry) || relatedPids.has(entry.pid)) continue;
    unrelatedRuntimes[runtime] += 1;
  }

  const serverMap = new Map();
  for (const instance of instances) {
    if (!serverMap.has(instance.server)) {
      serverMap.set(instance.server, {
        server: instance.server,
        instances: 0,
        active: 0,
        orphanCandidates: 0,
        grace: 0,
        processes: 0,
        workingSetMb: 0
      });
    }
    const summary = serverMap.get(instance.server);
    summary.instances += 1;
    summary[instance.state === "orphan" ? "orphanCandidates" : instance.state] += 1;
    summary.processes += instance.processCount;
    summary.workingSetMb = Math.round((summary.workingSetMb + instance.workingSetMb) * 10) / 10;
  }

  const sessions = sessionProcesses.map((entry) => {
    const ownedInstances = instanceRecords.filter((instance) => instance.ownerPid === entry.pid);
    const ownedPids = new Set();
    for (const instance of ownedInstances) {
      for (const pid of instance.processIds) ownedPids.add(pid);
    }
    return {
      pid: entry.pid,
      startedAt: entry.createdAt,
      mcpInstances: ownedInstances.length,
      helperProcesses: ownedPids.size,
      workingSetMb: mb([...ownedPids].reduce(
        (sum, pid) => sum + Number(byPid.get(pid)?.workingSetBytes || 0),
        Number(entry.workingSetBytes || 0)
      ))
    };
  }).sort((left, right) => left.pid - right.pid);

  const cleanupCandidates = instances
    .filter((instance) => instance.cleanupEligible)
    .map((instance) => ({
      rootPid: instance.rootPid,
      rootCreatedAt: instance.startedAt,
      server: instance.server,
      ageSeconds: instance.ageSeconds,
      processCount: instance.processCount,
      workingSetMb: instance.workingSetMb
    }));

  return {
    schemaVersion: 2,
    generatedAt: new Date(now).toISOString(),
    status: "ok",
    detailAvailable: true,
    codexSessions: sessions.length,
    codexProcessCount: normalized.filter(isCodexProcess).length,
    claudeProcessCount: normalized.filter(isClaudeProcess).length,
    // A session is a Claude process with no Claude ancestor; its helpers and
    // relaunched children are part of the same session.
    claudeSessions: normalized.filter((entry) => isClaudeProcess(entry)
      && !walkAncestors(entry.parentPid, byPid).some(isClaudeProcess)).length,
    localMcpInstances: instances.length,
    activeMcpInstances: instances.filter((instance) => instance.state === "active").length,
    orphanCandidates: cleanupCandidates.length,
    graceInstances: instances.filter((instance) => instance.state === "grace").length,
    mcpHelperProcesses: relatedPids.size,
    mcpWorkingSetMb: mb([...relatedPids].reduce(
      (sum, pid) => sum + Number(byPid.get(pid)?.workingSetBytes || 0),
      0
    )),
    unrelatedRuntimes,
    sessions,
    servers: [...serverMap.values()].sort((left, right) => left.server.localeCompare(right.server)),
    instances,
    cleanupCandidates,
    safety: [
      "Active MCP trees with a live Codex or Claude Code ancestor, started by the AgentChef Serena pool manager, or still attached to any live parent, are never cleanup candidates.",
      "Unowned MCP trees stay in a grace period before they can be selected.",
      "Unrelated Node, Python, browser, product, and development-server processes are excluded.",
      "Cleanup requires explicit --apply, except for a separately trusted SessionEnd ownership snapshot."
    ]
  };
}

export function verifyCleanupPlan(processes, plan) {
  const normalized = normalizedSnapshot(processes);
  const { byPid } = processMaps(normalized);
  return (Array.isArray(plan) ? plan : []).filter((item) => {
    const rootPid = Number(item?.rootPid);
    const current = byPid.get(rootPid);
    const expected = {
      pid: rootPid,
      createdAt: normalizeCreatedAt(item?.rootCreatedAt)
    };
    if (!sameProcessIdentity(current, expected)) return false;
    if (mcpServerFor(current) !== item.server) return false;
    if (nearestSessionOwner(current, byPid)) return false;
    return parentEnded(current, byPid) && serverRoot(current, item.server, byPid).pid === rootPid;
  });
}

export function captureSessionOwnedSnapshot(processes, hookPid = process.pid) {
  const normalized = normalizedSnapshot(processes);
  const { byPid } = processMaps(normalized);
  const hook = byPid.get(Number(hookPid));
  if (!hook) return null;
  const owner = nearestCodexAncestor(hook, byPid);
  if (!owner) return null;
  const ownerChain = [owner];
  for (const ancestor of walkAncestors(owner.parentPid, byPid)) {
    if (!isCodexProcess(ancestor)) break;
    ownerChain.push(ancestor);
  }
  const owned = normalized
    .filter((entry) => (
      !isControlProcess(entry)
      && Boolean(mcpServerFor(entry))
      && nearestCodexAncestor(entry, byPid)?.pid === owner.pid
    ))
    .map((entry) => ({
      pid: entry.pid,
      parentPid: entry.parentPid,
      name: normalizeName(entry.name),
      server: mcpServerFor(entry),
      createdAt: entry.createdAt
    }))
    .sort((left, right) => left.pid - right.pid);
  return {
    schemaVersion: 1,
    capturedAt: new Date().toISOString(),
    ownerPid: owner.pid,
    ownerChain: ownerChain.map((entry) => ({
      pid: entry.pid,
      createdAt: entry.createdAt
    })),
    processes: owned
  };
}

function snapshotServerRoot(entry, snapshotByPid) {
  let root = entry;
  const visited = new Set([entry.pid]);
  let parent = snapshotByPid.get(entry.parentPid);
  while (parent && parent.server === entry.server && !visited.has(parent.pid)) {
    visited.add(parent.pid);
    root = parent;
    parent = snapshotByPid.get(parent.parentPid);
  }
  return root;
}

export function buildOwnedCleanupPlan(processes, snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.processes)) return [];
  const normalized = normalizedSnapshot(processes);
  const { byPid } = processMaps(normalized);
  if ((snapshot.ownerChain || []).some((owner) => sameProcessIdentity(byPid.get(owner.pid), owner))) {
    return [];
  }

  const snapshotByPid = new Map(snapshot.processes.map((entry) => [entry.pid, entry]));
  const roots = snapshot.processes.filter((entry) => (
    snapshotServerRoot(entry, snapshotByPid).pid === entry.pid
  ));
  const plan = [];
  for (const root of roots) {
    const current = byPid.get(root.pid);
    if (!sameProcessIdentity(current, root) || mcpServerFor(current) !== root.server) continue;
    const memberPids = snapshot.processes
      .filter((entry) => (
        entry.server === root.server
        && snapshotServerRoot(entry, snapshotByPid).pid === root.pid
      ))
      .map((entry) => entry.pid)
      .filter((pid) => {
        const candidate = byPid.get(pid);
        return sameProcessIdentity(candidate, snapshotByPid.get(pid))
          && mcpServerFor(candidate) === root.server;
      });
    plan.push({
      rootPid: root.pid,
      rootCreatedAt: root.createdAt,
      server: root.server,
      processCount: memberPids.length,
      ownershipReceipt: {
        schemaVersion: 1,
        ownerPid: snapshot.ownerPid,
        ownerChain: (snapshot.ownerChain || []).map((owner) => ({
          pid: owner.pid,
          createdAt: owner.createdAt
        })),
        rootPid: root.pid,
        rootCreatedAt: root.createdAt,
        server: root.server,
        processes: snapshot.processes
          .filter((entry) => (
            entry.server === root.server
            && snapshotServerRoot(entry, snapshotByPid).pid === root.pid
          ))
          .map((entry) => ({
            pid: entry.pid,
            parentPid: entry.parentPid,
            server: entry.server,
            createdAt: entry.createdAt
          }))
      }
    });
  }
  return plan.sort((left, right) => left.rootPid - right.rootPid);
}

// The SessionEnd hook records only its session owner (pid and start time);
// reading the whole process table takes seconds on Windows, longer than Codex
// lets a SessionEnd hook run. After the owner has exited, the sweep reads the
// table and keeps only MCP trees the owner started: a direct child of the
// owner's pid with a signature, created after the owner started, and older
// than any process that later reused the owner's pid.
export function buildOwnerExitPlan(processes, owner) {
  const ownerPid = Number(owner?.pid);
  const ownerCreatedAt = normalizeCreatedAt(owner?.createdAt);
  if (!Number.isInteger(ownerPid) || ownerPid <= 0 || !ownerCreatedAt) return [];
  const normalized = normalizedSnapshot(processes);
  const { byPid, children } = processMaps(normalized);
  const live = byPid.get(ownerPid);
  if (sameProcessIdentity(live, { pid: ownerPid, createdAt: ownerCreatedAt })) return [];
  const ownerTime = Date.parse(ownerCreatedAt);
  const reusedTime = live?.createdAt ? Date.parse(live.createdAt) : null;
  const plan = [];
  for (const root of normalized) {
    if (root.parentPid !== ownerPid || !root.createdAt || isControlProcess(root)) continue;
    const server = mcpServerFor(root);
    if (!server) continue;
    const created = Date.parse(root.createdAt);
    if (!(created >= ownerTime)) continue;
    if (reusedTime !== null && !(created < reusedTime)) continue;
    const members = serverMembers(root, server, children);
    plan.push({
      rootPid: root.pid,
      rootCreatedAt: root.createdAt,
      server,
      processCount: members.length,
      ownershipReceipt: {
        schemaVersion: 1,
        ownerPid,
        ownerChain: [{ pid: ownerPid, createdAt: ownerCreatedAt }],
        rootPid: root.pid,
        rootCreatedAt: root.createdAt,
        server,
        processes: members.map((entry) => ({ pid: entry.pid, parentPid: entry.parentPid, server, createdAt: entry.createdAt }))
      }
    });
  }
  return plan.sort((left, right) => left.rootPid - right.rootPid);
}

// "pid:startMs:name" entries, nearest first, as the Windows hook wrapper
// passes them. The first Codex or Claude entry is the owner.
export function ownerFromChain(chainText) {
  for (const part of String(chainText || "").split(",")) {
    const match = /^(\d+):(\d+):(.+)$/.exec(part.trim());
    if (!match) continue;
    const entry = { pid: Number(match[1]), name: match[3], commandLine: "" };
    if (isCodexProcess(entry) || isClaudeProcess(entry)) {
      return { pid: entry.pid, createdAt: new Date(Number(match[2])).toISOString() };
    }
  }
  return null;
}

function lookupProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "win32") {
    const command = `$ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object ProcessId,ParentProcessId,Name,CommandLine,CreationDate | ConvertTo-Json -Compress`;
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8", windowsHide: true, timeout: 5_000 });
    if (result.error || result.status !== 0 || !String(result.stdout || "").trim()) return null;
    try {
      return parsePowerShellSnapshot(result.stdout)[0] || null;
    } catch {
      return null;
    }
  }
  const result = spawnSync("ps", ["-o", "pid=,ppid=,rss=,lstart=,comm=,args=", "-p", String(pid)], { encoding: "utf8", timeout: 5_000, env: { ...process.env, LC_ALL: "C" } });
  if (result.error || result.status !== 0) return null;
  return parseUnixProcessLines(result.stdout)[0] || null;
}

// The nearest Codex or Claude process above the hook, at most three levels up
// (a shell may sit in between).
function resolveSessionOwner(startPid) {
  let pid = Number(startPid);
  for (let level = 0; level < 3 && pid > 0; level += 1) {
    const entry = lookupProcess(pid);
    if (!entry) return null;
    if ((isCodexProcess(entry) || isClaudeProcess(entry)) && entry.createdAt) return { pid: entry.pid, createdAt: entry.createdAt };
    pid = entry.parentPid;
  }
  return null;
}

function receiptMatchesPlan(item, byPid) {
  const receipt = item?.ownershipReceipt;
  if (!receipt || receipt.schemaVersion !== 1 || !Array.isArray(receipt.processes)) return null;
  const rootPid = Number(item?.rootPid);
  const root = byPid.get(rootPid);
  if (!sameProcessIdentity(root, { pid: rootPid, createdAt: normalizeCreatedAt(item?.rootCreatedAt) })) return null;
  if (receipt.rootPid !== rootPid
    || normalizeCreatedAt(receipt.rootCreatedAt) !== normalizeCreatedAt(item?.rootCreatedAt)
    || receipt.server !== item?.server
    || mcpServerFor(root) !== item?.server
    || serverRoot(root, item.server, byPid).pid !== rootPid
    || !parentEnded(root, byPid)
    || nearestSessionOwner(root, byPid)) return null;
  if (!Array.isArray(receipt.ownerChain) || receipt.ownerChain.length === 0
    || Number(receipt.ownerPid) !== Number(receipt.ownerChain[0]?.pid)
    || receipt.ownerChain.some((owner) => !Number.isInteger(Number(owner?.pid)) || !normalizeCreatedAt(owner?.createdAt))) return null;
  if (receipt.ownerChain.some((owner) => sameProcessIdentity(byPid.get(Number(owner?.pid)), owner))) return null;

  const members = receipt.processes.map((member) => byPid.get(Number(member?.pid)));
  if (members.length === 0 || members.some((member, index) => (
    !sameProcessIdentity(member, receipt.processes[index])
    || mcpServerFor(member) !== item.server
  ))) return null;
  if (!members.some((member) => member.pid === rootPid)) return null;
  return members;
}

// Stops one verified server tree. taskkill /T takes whatever hangs below a pid,
// so it is used only when all of that is verified too; otherwise the verified
// processes are stopped one by one and everything else is left running.
function stopServerTree(rootPid, members, children, { platform, run, timeoutMs }) {
  const verified = new Set(members.map((member) => member.pid));
  const ordered = [...descendantsFirst(members, rootPid), rootPid];
  const windows = platform === "win32";
  const wholeTree = windows && descendantsOf(rootPid, children).every((entry) => verified.has(entry.pid));
  const targets = wholeTree ? [rootPid] : ordered;
  const results = targets.map((targetPid) => run(
    windows ? "taskkill.exe" : "kill",
    windows ? ["/PID", String(targetPid), ...(wholeTree ? ["/T"] : []), "/F"] : ["-TERM", String(targetPid)],
    { encoding: "utf8", windowsHide: true, timeout: Number(timeoutMs || 15_000) }
  ));
  // One by one, a parent may exit as soon as its child stops: taskkill's 128
  // ("not found") then means it is already gone.
  const failed = results.find((entry) => entry.error
    || (entry.status !== 0 && !(windows && !wholeTree && entry.status === 128)));
  return {
    ok: !failed,
    stopped: !failed,
    exitCode: (failed || results.at(-1)).status,
    error: failed ? (failed.error?.message || String(failed.stderr || failed.stdout || "").trim()) : null
  };
}

function descendantsFirst(members, rootPid) {
  const memberIds = new Set(members.map((member) => member.pid));
  const children = new Map();
  for (const member of members) {
    if (!memberIds.has(member.parentPid)) continue;
    if (!children.has(member.parentPid)) children.set(member.parentPid, []);
    children.get(member.parentPid).push(member);
  }
  const ordered = [];
  const visit = (pid, visited = new Set()) => {
    if (visited.has(pid)) return;
    visited.add(pid);
    for (const child of children.get(pid) || []) visit(child.pid, visited);
    if (pid !== rootPid) ordered.push(pid);
  };
  visit(rootPid);
  return ordered;
}

function parsePowerShellSnapshot(stdout) {
  const parsed = JSON.parse(String(stdout || "null"));
  return normalizedSnapshot(parsed == null ? [] : Array.isArray(parsed) ? parsed : [parsed]);
}

function collectWindowsSnapshot() {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "@(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,CreationDate,WorkingSetSize) | ConvertTo-Json -Compress"
  ].join("; ");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", command],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: MAX_BUFFER
    }
  );
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || String(result.stderr || result.stdout || `exit ${result.status}`).trim());
  }
  return parsePowerShellSnapshot(result.stdout);
}

function parseUnixProcessLines(stdout) {
  const processes = [];
  for (const line of String(stdout || "").split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(\S+)\s+(\d{4})\s+(\S+)\s+(.*)$/);
    if (!match) continue;
    processes.push(normalizeProcessEntry({
      pid: Number(match[1]),
      parentPid: Number(match[2]),
      workingSetBytes: Number(match[3]) * 1024,
      createdAt: `${match[4]} ${match[5]} ${match[6]} ${match[7]} ${match[8]}`,
      name: match[9],
      commandLine: match[10]
    }));
  }
  return processes;
}

function collectUnixSnapshot() {
  // lstart is locale-formatted; under a non-English locale Date.parse fails,
  // every process loses its start time, and nothing is ever eligible.
  const result = spawnSync(
    "ps",
    ["-axo", "pid=,ppid=,rss=,lstart=,comm=,args="],
    {
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: MAX_BUFFER,
      env: { ...process.env, LC_ALL: "C" }
    }
  );
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || String(result.stderr || result.stdout || `exit ${result.status}`).trim());
  }
  return parseUnixProcessLines(result.stdout);
}

export function collectProcessSnapshot() {
  try {
    return {
      ok: true,
      source: process.platform === "win32" ? "Win32_Process" : "ps",
      processes: process.platform === "win32" ? collectWindowsSnapshot() : collectUnixSnapshot(),
      error: null
    };
  } catch (error) {
    return {
      ok: false,
      source: process.platform === "win32" ? "Win32_Process" : "ps",
      processes: [],
      error: safeCollectionError(error)
    };
  }
}

function fallbackRuntimeCounts() {
  const counts = { node: 0, python: 0, serena: 0, uvx: 0, codex: 0 };
  const command = process.platform === "win32" ? "tasklist.exe" : "ps";
  const args = process.platform === "win32" ? ["/fo", "csv", "/nh"] : ["-axo", "comm="];
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: MAX_BUFFER
  });
  if (result.error || result.status !== 0) return counts;
  for (const line of String(result.stdout || "").split(/\r?\n/)) {
    const rawName = process.platform === "win32"
      ? line.match(/^"([^"]+)"/)?.[1]
      : line.trim();
    const name = normalizeName(rawName);
    if (name === "codex" || name.startsWith("codex-command-runner")) counts.codex += 1;
    const runtime = RUNTIME_NAMES.get(name);
    if (runtime) counts[runtime] += 1;
  }
  return counts;
}

export function buildProcessAudit(options = {}) {
  const collected = collectProcessSnapshot();
  if (collected.ok) {
    return {
      ...analyzeProcessSnapshot(collected.processes, options),
      platform: process.platform,
      source: collected.source,
      error: null
    };
  }
  const fallback = fallbackRuntimeCounts();
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    source: "fallback-name-count",
    status: "attention",
    detailAvailable: false,
    codexSessions: fallback.codex,
    codexProcessCount: fallback.codex,
    localMcpInstances: 0,
    activeMcpInstances: 0,
    orphanCandidates: 0,
    graceInstances: 0,
    mcpHelperProcesses: 0,
    mcpWorkingSetMb: 0,
    unrelatedRuntimes: {
      node: fallback.node,
      python: fallback.python,
      serena: fallback.serena,
      uvx: fallback.uvx
    },
    sessions: [],
    servers: [],
    instances: [],
    cleanupCandidates: [],
    error: collected.error,
    safety: [
      "Detailed parent/child inspection was unavailable; no cleanup plan was produced.",
      "Name-only fallback counts are evidence of load, not proof that a process is stale."
    ]
  };
}

export function terminateCleanupPlan(plan, options = {}) {
  const collected = Array.isArray(options.processes)
    ? { ok: true, processes: normalizedSnapshot(options.processes), error: null }
    : collectProcessSnapshot();
  if (!collected.ok) {
    return (Array.isArray(plan) ? plan : []).map((item) => ({
      rootPid: Number(item?.rootPid),
      server: item?.server,
      ok: false,
      stopped: false,
      exitCode: null,
      error: `Process identity recheck unavailable: ${collected.error}`
    }));
  }
  const { byPid, children } = processMaps(collected.processes);
  const platform = options.platform || process.platform;
  const run = options.spawnSync || spawnSync;
  const results = [];
  for (const item of Array.isArray(plan) ? plan : []) {
    const pid = Number(item?.rootPid);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
    const members = receiptMatchesPlan(item, byPid);
    if (!members) {
      results.push({
        rootPid: pid,
        server: item.server,
        ok: true,
        stopped: false,
        exitCode: null,
        error: null,
        skippedReason: "Process lacked a trusted ownership receipt, exited, changed identity, gained an active Codex owner, or no longer matched the captured MCP tree."
      });
      continue;
    }
    results.push({
      rootPid: pid,
      server: item.server,
      ...stopServerTree(pid, members, children, { platform, run, timeoutMs: options.timeoutMs })
    });
  }
  return results;
}

// A manual --cleanup-stale --apply. The audit's candidates carry no session
// receipt, so each one is checked again against a fresh process table right
// before the stop: same pid and start time, still without any live Codex,
// Claude Code, or Serena pool owner, and still past the grace period. Only
// then is the tree stopped.
export function terminateStaleCandidates(candidates, options = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const fresh = Array.isArray(options.processes)
    ? { ok: true, processes: normalizedSnapshot(options.processes), error: null }
    : collectProcessSnapshot();
  if (!fresh.ok) {
    return list.map((item) => ({ rootPid: Number(item?.rootPid), server: item?.server, ok: false, stopped: false, exitCode: null, error: `Process identity recheck unavailable: ${fresh.error}` }));
  }
  const again = analyzeProcessSnapshot(fresh.processes, { now: options.now, orphanGraceMs: options.orphanGraceMs ?? DEFAULT_ORPHAN_GRACE_MS });
  const confirmed = new Set(again.cleanupCandidates.map((item) => `${item.rootPid}|${item.rootCreatedAt}`));
  const { byPid, children } = processMaps(fresh.processes);
  const platform = options.platform || process.platform;
  const run = options.spawnSync || spawnSync;
  const results = [];
  for (const item of list) {
    const pid = Number(item?.rootPid);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
    if (!confirmed.has(`${pid}|${item?.rootCreatedAt}`)) {
      results.push({ rootPid: pid, server: item?.server, ok: true, stopped: false, exitCode: null, error: null, skippedReason: "No longer a stale candidate on recheck: it exited, changed identity, or gained a live owner." });
      continue;
    }
    const members = serverMembers(byPid.get(pid), item.server, children);
    results.push({
      rootPid: pid,
      server: item.server,
      ...stopServerTree(pid, members, children, { platform, run, timeoutMs: options.timeoutMs })
    });
  }
  return results;
}

// Applied with candidates but nothing stopped is not a success.
export function staleCleanupExitCode(candidates, results) {
  if (results.some((item) => !item.ok)) return 1;
  if ((candidates || []).length > 0 && !results.some((item) => item.stopped)) return 1;
  return 0;
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      input += chunk;
      if (input.length > 1_000_000) reject(new Error("Hook input exceeded 1 MB."));
    });
    process.stdin.on("end", () => resolve(input));
    process.stdin.on("error", reject);
  });
}

// On a shared host another user could create the temp folder first; refuse a
// folder that is not ours, is a link, or is open to group or others.
function assertPrivateStateRoot() {
  if (typeof process.getuid !== "function") return;
  const stat = fs.lstatSync(SESSION_STATE_ROOT);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
    throw new Error("SessionEnd state folder is not private to this user.");
  }
}

function createOwnedSweepState(snapshot) {
  fs.mkdirSync(SESSION_STATE_ROOT, { recursive: true, mode: 0o700 });
  assertPrivateStateRoot();
  const statePath = path.join(SESSION_STATE_ROOT, `${crypto.randomUUID()}.json`);
  fs.writeFileSync(statePath, JSON.stringify(snapshot), { encoding: "utf8", mode: 0o600, flag: "wx" });
  return statePath;
}

function consumeOwnedSweepState(statePath) {
  const resolvedRoot = path.resolve(SESSION_STATE_ROOT);
  const resolvedState = path.resolve(String(statePath || ""));
  if (path.dirname(resolvedState) !== resolvedRoot || !/^[0-9a-f-]{36}\.json$/i.test(path.basename(resolvedState))) {
    throw new Error("SessionEnd state path is invalid.");
  }
  assertPrivateStateRoot();
  const stat = fs.lstatSync(resolvedState);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1_000_000) throw new Error("SessionEnd state is invalid.");
  const content = fs.readFileSync(resolvedState, "utf8");
  fs.unlinkSync(resolvedState);
  return JSON.parse(content);
}

function recordOwnedSweepOutcome(snapshot, results, error = null) {
  try {
    fs.mkdirSync(SESSION_OUTCOME_ROOT, { recursive: true, mode: 0o700 });
    const outcome = {
      schemaVersion: "agentchef.session-end-outcome.v1",
      recordedAt: new Date().toISOString(),
      ownerPid: snapshot?.ownerPid || snapshot?.owner?.pid || null,
      resultCount: results.length,
      failedCount: results.filter((item) => !item.ok).length,
      results: results.map((item) => ({ pid: item.rootPid, server: item.server, ok: item.ok, exitCode: item.exitCode ?? null })),
      error: error ? String(error.message || error) : null
    };
    fs.writeFileSync(path.join(SESSION_OUTCOME_ROOT, `${Date.now()}-${crypto.randomUUID()}.json`), JSON.stringify(outcome), { encoding: "utf8", mode: 0o600, flag: "wx" });
    // Every ended session adds a file; names start with the time, so the oldest sort first.
    const kept = fs.readdirSync(SESSION_OUTCOME_ROOT).filter((name) => /^\d+-[0-9a-f-]+\.json$/.test(name)).sort();
    for (const name of kept.slice(0, -SESSION_OUTCOME_LIMIT)) fs.rmSync(path.join(SESSION_OUTCOME_ROOT, name), { force: true });
  } catch {
    // The hook must stay silent and bounded even when its metadata sink is unavailable.
  }
}

function scheduleOwnedSweep(snapshot, delayMs) {
  // Tests read what would be scheduled instead of starting a real sweep.
  if (process.env.AGENTCHEF_TEST_MODE === "1" && process.env.AGENTCHEF_TEST_HYGIENE_RECORD) {
    fs.writeFileSync(process.env.AGENTCHEF_TEST_HYGIENE_RECORD, JSON.stringify({ snapshot, delayMs }));
    return;
  }
  const statePath = createOwnedSweepState(snapshot);
  const child = spawn(
    process.execPath,
    [scriptPath, "--owned-sweep-state", statePath, "--apply", "--delay-ms", String(delayMs)],
    {
      detached: true,
      windowsHide: true,
      stdio: "ignore"
    }
  );
  child.unref();
}

async function runSessionEndHook(delayMs, ownerChain) {
  const rawInput = await readStdin();
  let input;
  try { input = JSON.parse(rawInput || "{}"); } catch { return 0; }
  if (input.hook_event_name !== "SessionEnd") return 0;
  // An owner chain that was passed but names no Codex or Claude process means
  // the wrapper could not read it: no sweep, rather than a guess.
  const owner = ownerChain !== null ? ownerFromChain(ownerChain) : resolveSessionOwner(process.ppid);
  if (!owner) return 0;
  // A state folder that is not private means no sweep (fail closed), never a hook error.
  try { scheduleOwnedSweep({ schemaVersion: 2, owner }, delayMs); } catch { /* skipped */ }
  return 0;
}

function printHumanAudit(report) {
  console.log("Codex process hygiene");
  console.log(`Status: ${report.status}`);
  console.log(`Codex sessions: ${report.codexSessions}`);
  if (Number.isInteger(report.claudeSessions)) console.log(`Claude Code sessions: ${report.claudeSessions}`);
  console.log(`Local MCP instances: ${report.localMcpInstances} (${report.activeMcpInstances} active, ${report.orphanCandidates} orphan candidates, ${report.graceInstances} in grace)`);
  console.log(`MCP helper processes: ${report.mcpHelperProcesses} (${report.mcpWorkingSetMb} MB working set)`);
  console.log(`Unrelated runtimes: node=${report.unrelatedRuntimes.node}, python=${report.unrelatedRuntimes.python}, serena=${report.unrelatedRuntimes.serena}, uvx=${report.unrelatedRuntimes.uvx}`);
  if (report.error) console.log(`Attention: ${report.error}`);
  for (const server of report.servers) {
    console.log(`- ${server.server}: instances=${server.instances}, active=${server.active}, orphan=${server.orphanCandidates}, grace=${server.grace}, processes=${server.processes}`);
  }
  if (Array.isArray(report.cleanupResults)) {
    const stopped = report.cleanupResults.filter((item) => item.stopped).length;
    const skipped = report.cleanupResults.filter((item) => item.ok && !item.stopped).length;
    const failed = report.cleanupResults.filter((item) => !item.ok).length;
    console.log(`Cleanup result: stopped=${stopped}, skipped=${skipped}, failed=${failed}`);
  }
}

export async function runProcessHygieneCli(argv) {
  let json = false;
  let apply = false;
  let cleanupStale = false;
  let sessionEnd = false;
  let ownedSweep = null;
  let ownedSweepState = null;
  let delayMs = DEFAULT_SESSION_END_DELAY_MS;
  let orphanGraceMs = DEFAULT_ORPHAN_GRACE_MS;
  let ownerChain = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    // One argument so an empty value survives Windows PowerShell 5.1, which
    // drops empty strings it passes to native commands.
    if (arg.startsWith("--owner-chain=")) { ownerChain = arg.slice("--owner-chain=".length); continue; }
    // Which agent runs the hook; the owner lookup already tells them apart.
    if (arg === "--runtime") { index += 1; continue; }
    if (arg === "--json") json = true;
    else if (arg === "--apply") apply = true;
    else if (arg === "--cleanup-stale") cleanupStale = true;
    else if (arg === "--session-end") sessionEnd = true;
    else if (arg === "--owned-sweep") ownedSweep = argv[++index];
    else if (arg === "--owned-sweep-state") ownedSweepState = argv[++index];
    else if (arg === "--delay-ms") delayMs = parsePositiveInteger(argv[++index], DEFAULT_SESSION_END_DELAY_MS);
    else if (arg === "--grace-ms") orphanGraceMs = parsePositiveInteger(argv[++index], DEFAULT_ORPHAN_GRACE_MS);
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (sessionEnd) return runSessionEndHook(delayMs, ownerChain);
  if (ownedSweep) {
    throw new Error("--owned-sweep no longer accepts serialized snapshots.");
  }
  if (ownedSweepState) {
    if (!apply) throw new Error("--owned-sweep requires --apply.");
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    let snapshot;
    try { snapshot = consumeOwnedSweepState(ownedSweepState); } catch (error) {
      recordOwnedSweepOutcome(null, [], error);
      return 0;
    }
    if (!snapshot || typeof snapshot !== "object") {
      recordOwnedSweepOutcome(null, [], new Error("SessionEnd state is empty."));
      return 0;
    }
    const collected = collectProcessSnapshot();
    if (!collected.ok) {
      recordOwnedSweepOutcome(snapshot, [], collected.error || new Error("Process snapshot unavailable."));
      return 0;
    }
    const plan = snapshot?.schemaVersion === 2
      ? buildOwnerExitPlan(collected.processes, snapshot.owner)
      : buildOwnedCleanupPlan(collected.processes, snapshot);
    const results = terminateCleanupPlan(plan, { processes: collected.processes });
    recordOwnedSweepOutcome(snapshot, results);
    return 0;
  }

  if (apply && !cleanupStale) throw new Error("--apply requires --cleanup-stale.");
  const report = buildProcessAudit({ orphanGraceMs });
  let cleanupResults = [];
  if (cleanupStale && apply && report.detailAvailable) {
    cleanupResults = terminateStaleCandidates(report.cleanupCandidates, { orphanGraceMs });
  }
  const output = cleanupResults.length > 0 ? { ...report, cleanupResults } : report;
  if (json) console.log(JSON.stringify(output, null, 2));
  else printHumanAudit(output);
  return cleanupStale && apply ? staleCleanupExitCode(report.cleanupCandidates, cleanupResults) : 0;
}

const isMain = process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(scriptPath).toLowerCase(); } catch { return false; } })();
if (isMain) {
  try {
    process.exitCode = await runProcessHygieneCli(process.argv.slice(2));
  } catch (error) {
    console.error(`Codex process hygiene error: ${error.message}`);
    process.exitCode = 1;
  }
}

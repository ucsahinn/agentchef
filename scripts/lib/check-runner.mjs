// Runs one integration check for team-run. runCheck is synchronous, and spawnSync's own timeout stops only the direct child
// (cmd.exe for an npm check), so the check runs under this file as a watchdog that can stop the whole tree.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { processCreatedAt, stopChild } from "./codex-exec.mjs";
import { invokedDirectly } from "./invoked-directly.mjs";
import { cmdShimInvocation, resolveWindowsCli } from "./platform-command.mjs";
import { assertTeamTextSafe } from "./team-runtime.mjs";

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const TIMED_OUT = 124;
// How long the watchdog may take to stop a timed-out tree before it is stopped itself.
const STOP_GRACE_MS = 30_000;

export function runCheck(command, cwd, timeoutMs) {
  const parts = command.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((part) => part.replace(/"([^"]*)"/g, "$1")) || [];
  if (!parts.length) throw new Error("An integration check cannot be empty.");
  let invocation = { command: parts[0], args: parts.slice(1) };
  if (process.platform === "win32") {
    // Node ignores PATHEXT, so "npm" or "npx" must be resolved to its .cmd shim. cmdShimInvocation refuses what cmd.exe would reinterpret.
    const resolved = /[\\/.]/.test(invocation.command) ? invocation.command : resolveWindowsCli(invocation.command) || invocation.command;
    try { invocation = /\.(?:cmd|bat)$/i.test(resolved) ? cmdShimInvocation(resolved, invocation.args) : { command: resolved, args: invocation.args }; }
    catch (error) { return { command, status: 1, signal: null, stdout: "", stderr: "", error: error.message.split(":")[0] }; }
  }
  const request = JSON.stringify({ command: invocation.command, args: invocation.args, verbatim: invocation.options?.windowsVerbatimArguments === true, timeoutMs });
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), request], { cwd, encoding: "utf8", timeout: timeoutMs + STOP_GRACE_MS, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true });
  const timedOut = result.status === TIMED_OUT && Date.now() - startedAt >= timeoutMs;
  const safeOutput = (value) => { try { return assertTeamTextSafe(String(value || "")).slice(-10_000); } catch { return "[sensitive command output omitted]"; } };
  const error = timedOut ? `check timed out after ${timeoutMs} ms (ETIMEDOUT)` : result.error?.message;
  return { command, status: result.status ?? 1, signal: result.signal || null, stdout: safeOutput(result.stdout), stderr: safeOutput(result.stderr), error: error ? safeOutput(error) : null };
}

function watch({ command, args, verbatim, timeoutMs }) {
  const posix = process.platform !== "win32";
  const child = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"], detached: posix, windowsHide: true, windowsVerbatimArguments: verbatim });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    // The child is still held here, so its id cannot have been reused. Unproven processes are left alone.
    const createdAt = processCreatedAt(child.pid);
    if (!stopChild(child, { createdAt, cmdShim: false })) child.kill();
  }, timeoutMs);
  // On POSIX the check has its own process group, so an interrupt must be passed on.
  if (posix) for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { try { process.kill(-child.pid, signal); } catch { /* already over */ } process.exit(1); });
  child.once("error", (error) => { clearTimeout(timer); process.stderr.write(`${error.message}\n`); process.exitCode = 127; });
  child.once("exit", (code) => { clearTimeout(timer); process.exitCode = timedOut ? TIMED_OUT : code ?? 1; });
}

if (invokedDirectly(import.meta.url)) watch(JSON.parse(process.argv[2]));

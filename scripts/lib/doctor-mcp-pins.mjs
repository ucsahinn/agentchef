// G13: static MCP launcher pin audit. A bare package name, @latest, or a
// dist-tag is HIGH (npx fetches whatever is newest on every start); a version
// range is MEDIUM; an exact version is safe.
const LAUNCHERS = new Set(["npx", "bunx", "uvx", "pnpx", "pnpm", "yarn", "dlx"]);
const EXACT = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function launcherName(command) {
  const base = String(command ?? "").split(/[\\/]/).pop().toLowerCase().replace(/\.(?:cmd|exe|ps1)$/, "");
  return base;
}

export function extractPackageSpec(command, args = []) {
  const list = Array.isArray(args) ? args.map(String) : [];
  const name = launcherName(command);
  let tokens;
  if (LAUNCHERS.has(name)) tokens = list;
  else if (name === "cmd") {
    const index = list.findIndex((arg) => LAUNCHERS.has(launcherName(arg)));
    if (index === -1) return null;
    tokens = list.slice(index + 1);
  } else return null;
  for (const token of tokens) {
    if (token === "dlx" || token === "exec") continue;
    if (token.startsWith("-")) continue;
    return token;
  }
  return null;
}

export function classifyPackageSpec(spec) {
  const text = String(spec);
  const at = text.lastIndexOf("@");
  const hasVersion = at > 0;
  const version = hasVersion ? text.slice(at + 1) : "";
  if (!hasVersion || version === "") {
    return { severity: "high", reason: "no version pin (a bare name resolves to the newest release on every start)" };
  }
  if (EXACT.test(version)) return { severity: "safe", reason: "exact version" };
  if (/^[\^~<>=*xX]|\|\||\s|\.[xX*](?:\.|$)/.test(version)) {
    return { severity: "medium", reason: `version range ${version}` };
  }
  return { severity: "high", reason: `dist-tag ${version} moves without notice` };
}

export function auditMcpPins(servers) {
  const findings = [];
  let checked = 0;
  for (const server of servers) {
    const spec = server.package || extractPackageSpec(server.command, server.args);
    if (!spec) continue;
    checked += 1;
    const verdict = classifyPackageSpec(spec);
    if (verdict.severity !== "safe") findings.push({ server: server.name, spec, severity: verdict.severity, reason: verdict.reason });
  }
  return { checked, findings };
}

export function parseCodexMcpLaunchers(toml) {
  const servers = [];
  const heading = /^\[mcp_servers\.([A-Za-z0-9_-]+)\]\s*$/;
  let current = null;
  for (const line of String(toml).split(/\r?\n/)) {
    const match = heading.exec(line);
    if (match) { current = { name: match[1], command: null, args: [] }; servers.push(current); continue; }
    if (/^\[/.test(line)) { current = null; continue; }
    if (!current) continue;
    const command = /^command\s*=\s*"([^"]*)"/.exec(line);
    if (command) current.command = command[1];
    const args = /^args\s*=\s*(\[.*\])\s*$/.exec(line);
    if (args) { try { current.args = JSON.parse(args[1]); } catch { current.args = []; } }
  }
  return servers.filter((server) => server.command);
}

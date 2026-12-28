#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderWorkingAgreement } from "./lib/emitters/working-agreement.mjs";
import { validateCatalog as validateTeamModeCatalog } from "./validate-subscription-team-mode.mjs";
import {
  CliUsageError,
  installCliErrorBoundary
} from "./lib/cli-error-contract.mjs";
import { inspectClaudeNative, CLAUDE_PACKAGE } from "./lib/doctor-claude-native.mjs";
import { auditMcpPins, parseCodexMcpLaunchers } from "./lib/doctor-mcp-pins.mjs";
import { auditHookWiring } from "./lib/doctor-hook-wiring.mjs";
import { resolveClaudeHomes } from "./lib/targets/claude.mjs";
import { liveStatus } from "./lib/doctor-live-status.mjs";
import { inspectObservability } from "./lib/doctor-observability.mjs";
import { spawnHarnessCli } from "./lib/platform-command.mjs";
import { claudePluginHooks, workingAgreementSharedTokens } from "./render-target-artifacts.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "..");
const args = process.argv.slice(2);
installCliErrorBoundary({
  tool: "codex-doctor",
  argv: args,
  root,
  prefix: "AgentChef doctor error"
});

let jsonOutput = false;
let redactPaths = false;
let includeGlobal = false;
for (const arg of args) {
  if (arg === "--json") jsonOutput = true;
  else if (arg === "--redact-paths") redactPaths = true;
  else if (arg === "--include-global") includeGlobal = true;
  else if (arg === "--help" || arg === "-h") {
    console.log(`Usage: node scripts/codex-doctor.mjs [options]

Options:
  --json             Emit machine-readable JSON
  --redact-paths     Redact repository and home paths
  --include-global   Inspect installed global targets
`);
    process.exit(0);
  } else {
    throw new CliUsageError(`Unknown argument: ${arg}`);
  }
}

const localeCodes = ["tr"];
const agentConfigFiles = [
  "templates/codex/config.windows.toml",
  "templates/codex/config.unix.toml"
];

function posix(filePath) {
  return filePath.split(path.sep).join("/");
}

function readText(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function readJson(rel) {
  return JSON.parse(readText(rel));
}

function exists(rel) {
  return fs.existsSync(path.join(root, rel));
}

function redact(value) {
  if (!redactPaths || typeof value !== "string") return value;
  const home = os.homedir();
  // The repository first: it can sit inside the home folder.
  return value
    .replaceAll(root, "${REPO}")
    .replaceAll(root.replaceAll("\\", "/"), "${REPO}")
    .replaceAll(home, "${HOME}")
    .replaceAll(home.replaceAll("\\", "/"), "${HOME}");
}

function parseAgentBlocks(text) {
  const blocks = new Set();
  for (const match of text.matchAll(/^\[agents\.([A-Za-z0-9_.-]+)\]\s*$/gm)) {
    blocks.add(match[1]);
  }
  return blocks;
}

function parseMcpBlocks(text) {
  const blocks = new Set();
  for (const match of text.matchAll(/^\[mcp_servers\.([A-Za-z0-9_-]+)\]\s*$/gm)) {
    blocks.add(match[1]);
  }
  return blocks;
}

function isLocalizedDoc(file) {
  return /\.tr\.md$/.test(file);
}

function inspectAgents(failures) {
  const catalog = readJson("catalog/agents.json");
  const specialistNames = catalog.agents.map((agent) => agent.name);
  const coordinatorNames = (catalog.coordinators || []).map((coordinator) => coordinator.name);
  const catalogNames = new Set([...specialistNames, ...coordinatorNames]);
  const templateDir = path.join(root, "templates", "codex", "agents");
  const templateNames = new Set(
    fs.readdirSync(templateDir)
      .filter((file) => file.endsWith(".toml"))
      .map((file) => path.basename(file, ".toml"))
  );

  for (const name of catalogNames) {
    if (!templateNames.has(name)) failures.push(`Agent ${name} is missing templates/codex/agents/${name}.toml`);
  }
  for (const name of templateNames) {
    if (!catalogNames.has(name)) failures.push(`Agent template ${name}.toml is missing from catalog/agents.json`);
  }

  const configs = agentConfigFiles.map((rel) => {
    const blocks = parseAgentBlocks(readText(rel));
    for (const name of catalogNames) {
      if (!blocks.has(name)) failures.push(`${rel} is missing [agents.${name}]`);
    }
    for (const name of blocks) {
      if (!catalogNames.has(name)) failures.push(`${rel} has unmanaged agent block [agents.${name}]`);
    }
    return { file: rel, blockCount: blocks.size };
  });

  return {
    count: catalogNames.size,
    specialistCount: specialistNames.length,
    coordinatorCount: coordinatorNames.length,
    categories: [...new Set(catalog.agents.map((agent) => agent.category))].sort(),
    readOnlyCount: catalog.agents.filter((agent) => agent.sandboxMode === "read-only").length,
    workspaceWriteCount: catalog.agents.filter((agent) => agent.sandboxMode === "workspace-write").length,
    liveResearchCount: catalog.agents.filter((agent) => agent.webSearch === true).length,
    configs
  };
}

function inspectMcp(failures) {
  const catalog = readJson("catalog/mcp-servers.json");
  const catalogNames = new Set(catalog.servers.map((server) => server.name));
  const configs = agentConfigFiles.map((rel) => {
    const blocks = parseMcpBlocks(readText(rel));
    for (const name of catalogNames) {
      if (!blocks.has(name)) failures.push(`${rel} is missing [mcp_servers.${name}]`);
    }
    for (const name of blocks) {
      if (!catalogNames.has(name)) failures.push(`${rel} has unmanaged MCP block [mcp_servers.${name}]`);
    }
    return { file: rel, blockCount: blocks.size };
  });

  return {
    count: catalog.servers.length,
    enabledByDefault: catalog.servers.filter((server) => server.defaultEnabled === true).length,
    disabledByDefault: catalog.servers.filter((server) => server.defaultEnabled === false).length,
    highRiskCount: catalog.servers.filter((server) => server.risk === "high").length,
    configs
  };
}

function inspectDocs(failures) {
  const docsDir = path.join(root, "docs");
  const files = fs.readdirSync(docsDir).filter((file) => file.endsWith(".md")).sort();
  const fileSet = new Set(files);
  const baseDocs = files.filter((file) => !isLocalizedDoc(file));
  const missing = [];

  for (const file of baseDocs) {
    const slug = file.replace(/\.md$/, "");
    for (const locale of localeCodes) {
      const localized = `${slug}.${locale}.md`;
      if (!fileSet.has(localized)) {
        missing.push(`docs/${localized}`);
      }
    }
  }

  if (missing.length > 0) {
    failures.push(`Docs locale matrix is missing ${missing.length} file(s)`);
  }

  return {
    baseGuides: baseDocs.length,
    languages: localeCodes.length + 1,
    localizedFiles: files.length - baseDocs.length,
    missing
  };
}

function inspectInstallPlan(failures) {
  const plan = readJson("manifests/install-plan.json");
  const operationIds = new Set((plan.operations || []).map((operation) => operation.id));
  const globalWriteOperations = plan.operations.filter((operation) => {
    if (typeof operation.wouldMutateGlobalState === "boolean") return operation.wouldMutateGlobalState;
    if (["git-config", "skill-install", "write-marketplace"].includes(operation.kind)) return true;
    const targets = [operation.destination, operation.destinationDir, operation.value].filter(Boolean).join("\n");
    return /\$\{(?:CODEX_HOME|AGENTS_HOME|HOME)\}/.test(targets);
  });
  for (const [profileName, operationNames] of Object.entries(plan.profiles || {})) {
    for (const operationName of operationNames) {
      if (!operationIds.has(operationName)) {
        failures.push(`Install plan profile ${profileName} references unknown operation ${operationName}`);
      }
    }
  }

  return {
    manifestVersion: plan.manifestVersion || plan.schemaVersion,
    operations: plan.operations.length,
    defaultProfileOperations: plan.profiles.default?.length || 0,
    allProfileOperations: plan.profiles.all?.length || 0,
    globalWriteOperations: globalWriteOperations.length,
    backupOperations: plan.operations.filter((operation) => operation.backup === true).length
  };
}

function inspectSkills() {
  const catalog = readJson("catalog/skills.json");
  const lock = readJson("catalog/skills-lock.json");
  const skills = catalog.skills || [];
  return {
    catalogCount: skills.length,
    installableCount: skills.filter((skill) => skill.install === true).length,
    directInstallCount: skills.filter((skill) => skill.directInstall === true).length,
    lockEntries: Array.isArray(lock.entries) ? lock.entries.length : 0,
    highRiskInstallableCount: skills.filter((skill) => skill.install === true && skill.risk === "high").length
  };
}

// Claude Code target templates: the generated plugin manifest, subagent
// files, permission fragment, and rendered working agreement must all be
// present and current before an install can be trusted.
function inspectClaudeTemplates(failures) {
  const pluginRoot = "plugins/agentchef";
  const claudeManifestPath = `${pluginRoot}/.claude-plugin/plugin.json`;
  const codexManifestPath = `${pluginRoot}/.codex-plugin/plugin.json`;
  for (const required of [claudeManifestPath, "templates/claude/settings.fragment.json", "templates/claude/rules/agentchef-working-agreement.md", "templates/shared/working-agreement.md"]) {
    if (!exists(required)) failures.push(`Missing Claude target template: ${required}`);
  }
  let agents = 0;
  let version = null;
  let allow = 0;
  let ask = 0;
  try {
    const claudeManifest = readJson(claudeManifestPath);
    const codexManifest = readJson(codexManifestPath);
    version = claudeManifest.version;
    if (claudeManifest.version !== codexManifest.version) failures.push(`Claude plugin manifest version ${claudeManifest.version} differs from the Codex plugin manifest version ${codexManifest.version}`);
    const catalog = readJson("catalog/agents.json");
    const expectedAgents = (catalog.agents || []).length + (catalog.coordinators || []).length;
    agents = Array.isArray(claudeManifest.agents) ? claudeManifest.agents.length : 0;
    if (agents !== expectedAgents) failures.push(`Claude plugin manifest lists ${agents} agents but the catalog defines ${expectedAgents}`);
    for (const entry of claudeManifest.agents || []) {
      if (!exists(`${pluginRoot}/${String(entry).replace(/^\.\//, "")}`)) failures.push(`Claude plugin manifest references a missing agent file: ${entry}`);
    }
    // Only the reviewed hooks (Agent spawn guard, routing hint, SessionEnd hygiene) may ship to Claude.
    if (Object.hasOwn(claudeManifest, "hooks") && JSON.stringify(claudeManifest.hooks) !== JSON.stringify(claudePluginHooks)) {
      failures.push("Claude plugin manifest hooks differ from the reviewed Agent spawn guard, routing hint, and SessionEnd process-hygiene hooks");
    }
  } catch (error) {
    failures.push(`Claude plugin manifest is unreadable: ${error.message}`);
  }
  try {
    const fragment = readJson("templates/claude/settings.fragment.json");
    allow = Array.isArray(fragment.permissions?.allow) ? fragment.permissions.allow.length : 0;
    ask = Array.isArray(fragment.permissions?.ask) ? fragment.permissions.ask.length : 0;
    if (allow === 0 || ask === 0) failures.push("Claude settings fragment must carry generated allow and ask permission rules");
    for (const rule of [...(fragment.permissions?.allow || []), ...(fragment.permissions?.ask || [])]) {
      if (rule === "*" || rule === "Bash(*)" || /bypassPermissions/.test(rule)) failures.push(`Claude settings fragment contains a forbidden rule: ${rule}`);
    }
  } catch (error) {
    failures.push(`Claude settings fragment is unreadable: ${error.message}`);
  }
  try {
    const source = readText("templates/shared/working-agreement.md");
    const rendered = `${renderWorkingAgreement(source, "claude", workingAgreementSharedTokens()).trimEnd()}\n`;
    const committed = readText("templates/claude/rules/agentchef-working-agreement.md").replace(/\r\n/g, "\n");
    if (rendered !== committed) failures.push("templates/claude/rules/agentchef-working-agreement.md is stale; run npm run render:targets");
  } catch (error) {
    failures.push(`Claude working agreement could not be rendered: ${error.message}`);
  }
  return { pluginManifestVersion: version, agents, permissionRules: { allow, ask } };
}

function inspectGlobalTargets() {
  if (!includeGlobal) {
    return {
      inspected: false,
      note: "Global Codex, Agents, and Git targets were not inspected. Use --include-global for no-write existence checks."
    };
  }

  const home = os.homedir();
  const codexHome = path.resolve(process.env.CODEX_HOME || path.join(home, ".codex"));
  const agentsHome = path.resolve(process.env.AGENTS_HOME || path.join(home, ".agents"));
  const targets = [
    path.join(codexHome, "AGENTS.md"),
    path.join(codexHome, "config.toml"),
    path.join(codexHome, "rules", "default.rules"),
    path.join(agentsHome, "plugins", "marketplace.json"),
    path.join(home, ".gitignore_global"),
    path.join(home, ".githooks", "pre-commit")
  ];

  return {
    inspected: true,
    targets: targets.map((target) => ({
      path: redact(target),
      exists: fs.existsSync(target)
    }))
  };
}

const failures = [];
const warnings = [];

// G13: HIGH findings in shipped catalog/templates fail; user-global findings warn.
function inspectMcpPinAudit(failures, warnings) {
  const catalog = readJson("catalog/mcp-servers.json");
  const shipped = [
    ...catalog.servers.filter((server) => server.package).map((server) => ({ name: server.name, command: "npx", args: ["-y", server.package] })),
    ...agentConfigFiles.flatMap((rel) => parseCodexMcpLaunchers(readText(rel)).map((server) => ({ ...server, name: `${rel}:${server.name}` })))
  ];
  const shippedAudit = auditMcpPins(shipped);
  for (const finding of shippedAudit.findings) {
    const line = `MCP pin ${finding.severity.toUpperCase()}: ${finding.server} uses ${finding.spec} (${finding.reason})`;
    (finding.severity === "high" ? failures : warnings).push(line);
  }
  const result = { shipped: { checked: shippedAudit.checked, findings: shippedAudit.findings }, user: { inspected: false, checked: 0, findings: [] } };
  if (includeGlobal) {
    const configPath = resolveClaudeHomes({ env: process.env, home: os.homedir() }).claudeJson;
    try {
      const userServers = Object.entries(JSON.parse(fs.readFileSync(configPath, "utf8")).mcpServers || {})
        .map(([name, server]) => ({ name, command: server.command, args: server.args }));
      const userAudit = auditMcpPins(userServers);
      result.user = { inspected: true, checked: userAudit.checked, findings: userAudit.findings };
      for (const finding of userAudit.findings) {
        warnings.push(`User MCP pin ${finding.severity.toUpperCase()}: ${finding.server} uses ${finding.spec} (${finding.reason})`);
      }
    } catch { /* no readable user config: nothing to audit */ }
  }
  return result;
}

function inspectObservabilityReadiness(failures) {
  const result = inspectObservability({ exists, packageScripts: readJson("package.json").scripts || {} });
  failures.push(...result.failures);
  return result;
}

// G6, R7, R8: installed-state checks. Read-only; only run with --include-global.
function readNpmValue(args) {
  try {
    const result = spawnHarnessCli("npm", args, { encoding: "utf8", timeout: 20000, windowsHide: true });
    return result.status === 0 ? String(result.stdout).trim() : null;
  } catch { return null; }
}

function inspectInstalledHealth(failures, warnings) {
  if (!includeGlobal) return { inspected: false };
  const npmVersion = readNpmValue(["--version"]);
  const npmRoot = readNpmValue(["root", "-g"]);
  const allowRaw = readNpmValue(["config", "get", "allow-scripts"]);
  let binarySize = null;
  if (npmRoot) {
    const bin = path.join(npmRoot, ...CLAUDE_PACKAGE.split("/"), "bin", process.platform === "win32" ? "claude.exe" : "claude");
    try { binarySize = fs.statSync(bin).size; } catch { binarySize = null; }
  }
  const native = inspectClaudeNative({ binarySize, npmVersion, allowScripts: allowRaw && allowRaw !== "undefined" && allowRaw !== "null" ? allowRaw : "" });
  failures.push(...native.failures);
  if (native.binary.status === "missing") warnings.push("Claude Code native binary was not found in the global npm root; skipped (a native-installer copy is not checked).");

  const configDir = path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"));
  let hooks = { inspected: false };
  const settingsPath = path.join(configDir, "settings.json");
  let settings = null;
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    // No file is fine. A file that cannot be read hides every hook in it; the
    // parser's message is left out because it quotes the file.
    if (error?.code !== "ENOENT") {
      failures.push(redact(`${settingsPath} ${error instanceof SyntaxError ? "is not valid JSON" : `could not be read (${error?.code})`}; its hooks were not checked.`));
    }
  }
  if (settings) {
    const audit = auditHookWiring(settings, { configDir, home: os.homedir(), exists: (p) => fs.existsSync(p), expectedFingerprint: process.env.AGENTCHEF_HOOK_FINGERPRINT });
    failures.push(...audit.failures.map((line) => redact(line)));
    warnings.push(...audit.warnings);
    hooks = { inspected: true, hookCount: audit.hookCount, missing: audit.missing.length, unchecked: audit.unchecked, fingerprint: audit.fingerprint };
  }

  const codexConfig = path.join(path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), ".codex")), "config.toml");
  const installed = fs.existsSync(codexConfig) ? parseMcpBlocks(fs.readFileSync(codexConfig, "utf8")) : new Set();
  const ladder = {};
  for (const server of readJson("catalog/mcp-servers.json").servers) {
    const state = liveStatus({ configured: installed.has(server.name), authenticated: server.auth === "none" && installed.has(server.name) }).state;
    ladder[state] = (ladder[state] || 0) + 1;
  }
  return { inspected: true, claudeNative: native, hooks, mcpLiveStatus: ladder };
}

for (const required of [
  "catalog/agents.json",
  "catalog/mcp-servers.json",
  "catalog/skills.json",
  "catalog/skills-lock.json",
  "manifests/install-plan.json",
  "templates/codex/config.windows.toml",
  "templates/codex/config.unix.toml",
  "scripts/plan-install.mjs"
]) {
  if (!exists(required)) failures.push(`Missing required source file: ${required}`);
}

function inspectTeamMode(failures) {
  const catalogPath = path.join(root, "catalog/subscription-team-mode.json");
  const validatorPath = path.join(root, "scripts/validate-subscription-team-mode.mjs");
  const catalog = fs.existsSync(catalogPath) ? JSON.parse(fs.readFileSync(catalogPath, "utf8")) : null;
  if (!catalog) {
    failures.push("Missing team-mode contract catalog.");
    return { contract: { id: "team-mode.contract", status: "fail", roleTomlCount: 0, errors: ["catalog missing"] } };
  }
  const errors = validateTeamModeCatalog(catalog, root);
  if (!fs.existsSync(validatorPath)) errors.push("Missing team-mode contract validator.");
  const roleTomlCount = (catalog.workers?.allowedRoleIds || []).filter((roleId) => {
    const role = JSON.parse(fs.readFileSync(path.join(root, "catalog/agents.json"), "utf8")).agents.find((entry) => entry.name === roleId);
    return (role && fs.existsSync(path.join(root, "templates/codex", role.configFile))) || Boolean(catalog.workers?.domainRoles?.[roleId]);
  }).length;
  if (errors.length) failures.push(...errors.map((error) => `Team mode contract: ${error}`));
  return {
    contract: {
      id: "team-mode.contract",
      status: errors.length === 0 ? "ok" : "fail",
      roleTomlCount,
      errors
    }
  };
}

let report;
try {
  const packageJson = readJson("package.json");
  report = {
    schemaVersion: "agentchef.doctor.v1",
    generatedAt: new Date().toISOString(),
    repo: {
      root: redact(root),
      packageName: packageJson.name,
      packageVersion: packageJson.version,
      private: packageJson.private === true
    },
    sources: {
      codexManual: "https://developers.openai.com/codex/codex-manual.md",
      subagents: "https://developers.openai.com/codex/subagents",
      customization: "https://developers.openai.com/codex/concepts/customization",
      mcpConnectors: "https://developers.openai.com/api/docs/guides/tools-connectors-mcp",
      mcpSpec: "https://modelcontextprotocol.io/specification"
    },
    agents: inspectAgents(failures),
    mcp: inspectMcp(failures),
    skills: inspectSkills(),
    docs: inspectDocs(failures),
    installPlan: inspectInstallPlan(failures),
    claudeTemplates: inspectClaudeTemplates(failures),
    teamMode: inspectTeamMode(failures),
    mcpPins: inspectMcpPinAudit(failures, warnings),
    observability: inspectObservabilityReadiness(failures),
    installedHealth: inspectInstalledHealth(failures, warnings),
    globalTargets: inspectGlobalTargets(),
    warnings,
    failures
  };
} catch (error) {
  failures.push(error.message);
  report = {
    schemaVersion: "agentchef.doctor.v1",
    generatedAt: new Date().toISOString(),
    repo: { root: redact(root) },
    warnings,
    failures
  };
}

if (!includeGlobal) warnings.push("Global installed-state checks are skipped by default to keep doctor no-write and privacy-preserving.");

report.status = failures.length === 0 ? "ok" : "fail";

if (jsonOutput) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("AgentChef doctor");
  console.log(`Status: ${report.status}`);
  console.log(`Version: ${report.repo.packageVersion || "unknown"}`);
  if (report.agents) {
    console.log(`Agents: ${report.agents.count} (${report.agents.readOnlyCount} read-only, ${report.agents.workspaceWriteCount} workspace-write)`);
  }
  if (report.mcp) {
    console.log(`MCP servers: ${report.mcp.count} (${report.mcp.enabledByDefault} enabled, ${report.mcp.disabledByDefault} disabled)`);
  }
  if (report.skills) {
    console.log(`Skills: ${report.skills.catalogCount} cataloged, ${report.skills.installableCount} installable`);
  }
  if (report.docs) {
    console.log(`Docs: ${report.docs.baseGuides} guides x ${report.docs.languages} languages`);
  }
  if (report.installPlan) {
    console.log(`Install plan: ${report.installPlan.operations} operations, ${report.installPlan.globalWriteOperations} global-write operations`);
  }
  if (report.claudeTemplates) {
    console.log(`Claude target templates: ${report.claudeTemplates.agents} agents, ${report.claudeTemplates.permissionRules.allow} allow / ${report.claudeTemplates.permissionRules.ask} ask rules, plugin manifest ${report.claudeTemplates.pluginManifestVersion || "missing"}`);
  }
  if (report.mcpPins) console.log(`MCP pins: ${report.mcpPins.shipped.checked} shipped launcher(s) checked, ${report.mcpPins.shipped.findings.length} finding(s)`);
  if (report.observability) console.log(`Observability: ${report.observability.ready}/${report.observability.total} signal sources ready`);
  console.log(`Global targets: ${report.globalTargets?.inspected ? "inspected without writes" : "skipped"}`);
  for (const warning of warnings) console.log(`Warning: ${warning}`);
  for (const failure of failures) console.error(`Failure: ${failure}`);
}

// process.exit() right after printing cuts a large report off on a Linux
// pipe, where stdout writes are asynchronous; the exit code lets Node flush.
if (failures.length > 0) {
  process.exitCode = 1;
}

#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.cwd());
const failures = [];

const catalogPath = path.join(root, "catalog", "agents.json");
const configFiles = [
  "templates/codex/config.windows.toml",
  "templates/codex/config.unix.toml"
];
const agentDir = path.join(root, "templates", "codex", "agents");
const allowedSandboxModes = new Set(["read-only", "workspace-write"]);
const allowedModelSelections = new Set(["auto", "worker"]);
const allowedReasoningEfforts = new Set(["auto", "low", "medium", "high", "xhigh"]);
const minimumSourceBackedItems = 100;
// catalog claudeRuntime (ADR 009): only these keys, with Claude Code's values.
const claudeRuntimeKeys = new Set(["model", "effort", "maxTurns", "autoCompactWindow", "omitClaudeMd"]);
function checkClaudeRuntime(role) {
  const runtime = role.claudeRuntime;
  if (!runtime || typeof runtime !== "object") return fail(`Role ${role.name} must declare claudeRuntime.`);
  for (const key of Object.keys(runtime)) if (!claudeRuntimeKeys.has(key)) fail(`Role ${role.name} claudeRuntime has unknown key: ${key}`);
  if ("model" in runtime && !["sonnet", "opus", "haiku", "inherit"].includes(runtime.model)) fail(`Role ${role.name} claudeRuntime.model is unsupported: ${runtime.model}`);
  if ("effort" in runtime && !["low", "medium", "high", "xhigh", "max"].includes(runtime.effort)) fail(`Role ${role.name} claudeRuntime.effort is unsupported: ${runtime.effort}`);
  if ("maxTurns" in runtime && !(Number.isInteger(runtime.maxTurns) && runtime.maxTurns > 0)) fail(`Role ${role.name} claudeRuntime.maxTurns must be a positive integer.`);
  if ("autoCompactWindow" in runtime && !(Number.isInteger(runtime.autoCompactWindow) && runtime.autoCompactWindow >= 100000)) fail(`Role ${role.name} claudeRuntime.autoCompactWindow must be an integer >= 100000.`);
  if ("omitClaudeMd" in runtime && runtime.omitClaudeMd !== true) fail(`Role ${role.name} claudeRuntime.omitClaudeMd must be true when present.`);
  for (const tool of role.claudeOmitTools || []) if (!["Edit", "Write", "Bash"].includes(tool)) fail(`Role ${role.name} claudeOmitTools has unsupported tool: ${tool}`);
}
const minimumDistinctSourceMarkers = 20;

// A role may preload one skill. It has to be a harness skill that allows
// implicit invocation (an explicit-only skill cannot be preloaded in Claude
// Code either), and the role file has to tell Codex to load it.
const skillCatalogEntries = new Map(JSON.parse(fs.readFileSync(path.join(root, "catalog", "skills.json"), "utf8")).skills.map((skill) => [skill.name, skill]));
const bundledSkillDirectory = path.join(root, "plugins", "agentchef", "skills");
function validatePreloadSkill(role, template) {
  if (!Object.hasOwn(role, "preloadSkill")) {
    fail(`Role ${role.name} must declare preloadSkill (a skill name or null).`);
    return;
  }
  const skill = role.preloadSkill;
  if (skill === null) {
    if (template && /Load the `[a-z0-9-]+` skill before starting/.test(template)) fail(`Role ${role.name} loads a skill its catalog entry does not declare.`);
    return;
  }
  const entry = skillCatalogEntries.get(skill);
  const bundled = fs.existsSync(path.join(bundledSkillDirectory, skill));
  if (!entry && !bundled) fail(`Role ${role.name} preloadSkill ${skill} is not a harness skill.`);
  if (entry?.retired) fail(`Role ${role.name} preloadSkill ${skill} is retired.`);
  if (entry?.implicitInvocation === false) fail(`Role ${role.name} preloadSkill ${skill} is explicit-only and cannot be preloaded.`);
  if (template && !template.includes(`Load the \`${skill}\` skill before starting (Codex: \`$agentchef:${skill}\`; Claude Code preloads it).`)) {
    fail(`Role ${role.name} template must tell Codex to load ${skill} first.`);
  }
}

function fail(message) {
  failures.push(message);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function parseAgentBlocks(text) {
  const blocks = new Map();
  const lines = text.split(/\r?\n/);
  let currentName = null;
  let currentLines = [];

  function flush() {
    if (currentName) {
      blocks.set(currentName, `${currentLines.join("\n")}\n`);
    }
  }

  for (const line of lines) {
    const heading = line.match(/^\[agents\.([A-Za-z0-9_.-]+)\]\s*$/);
    if (heading) {
      flush();
      currentName = heading[1];
      currentLines = [];
      continue;
    }
    if (currentName && /^\[/.test(line)) {
      flush();
      currentName = null;
      currentLines = [];
      continue;
    }
    if (currentName) currentLines.push(line);
  }
  flush();

  return blocks;
}

function readTomlString(block, key) {
  const match = block.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"\\s*$`, "m"));
  return match ? match[1] : null;
}

function readTomlStringArray(block, key) {
  const match = block.match(new RegExp(`^${key}\\s*=\\s*\\[([^\\]]*)\\]\\s*$`, "m"));
  if (!match) return null;
  const values = [];
  const itemPattern = /"([^"]*)"/g;
  let item;
  while ((item = itemPattern.exec(match[1]))) {
    values.push(item[1]);
  }
  return values;
}

function readAgentTemplate(rel) {
  const full = path.join(root, "templates", "codex", rel);
  if (!fs.existsSync(full)) {
    fail(`Agent template missing: templates/codex/${rel}`);
    return null;
  }
  return fs.readFileSync(full, "utf8");
}

function validateTextContains(label, text, needle) {
  if (!text.includes(needle)) {
    fail(`${label} must include: ${needle}`);
  }
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

function collectSourceMarkers(text) {
  const markers = new Set();
  for (const match of text.matchAll(/\[Source: ([^\]]+)\]/g)) {
    for (const marker of match[1].split(";").map((item) => item.trim()).filter(Boolean)) {
      markers.add(marker);
    }
  }
  return markers;
}

function normalizeSentence(value) {
  return String(value || "").trim().replace(/[.;:!?]+$/u, "").replace(/\s+/g, " ");
}

function lowerFirst(value) {
  const normalized = normalizeSentence(value);
  return normalized ? `${normalized[0].toLowerCase()}${normalized.slice(1)}` : normalized;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sectionBetween(text, startNeedle, endNeedle) {
  const start = text.indexOf(startNeedle);
  if (start === -1) return "";
  const contentStart = start + startNeedle.length;
  const end = text.indexOf(endNeedle, contentStart);
  if (end === -1) return "";
  return text.slice(contentStart, end).trim();
}

function validateWorldClassBlock(agent, template) {
  const orderedSections = [
    "Authority metadata contract:",
    "Expertise signal contract:",
    "World-class specialist upgrade:",
    "Research-backed playbook:"
  ];
  let previousIndex = -1;
  for (const section of orderedSections) {
    const index = template.indexOf(section);
    if (index === -1) continue;
    if (index <= previousIndex) {
      fail(`Agent template ${agent.name} must order ${orderedSections.join(" -> ")}.`);
      break;
    }
    previousIndex = index;
  }

  const block = sectionBetween(template, "World-class specialist upgrade:", "Research-backed playbook:");
  const bullets = block.split(/\r?\n/).filter((line) => line.startsWith("- "));
  if (bullets.length < 4 || bullets.length > 6) {
    fail(`Agent template ${agent.name} world-class specialist upgrade must contain 4-6 bullets; found ${bullets.length}.`);
  }
  for (const bullet of bullets) {
    if (!bullet.includes("[Source:")) {
      fail(`Agent template ${agent.name} world-class specialist upgrade bullet must be source-backed: ${bullet}`);
    }
  }
  for (const required of [
    "senior specialist level",
    "domain-specific failure mode",
    "strictest applicable evidence grade",
    "senior peer reviewer",
    "unproven, unsafe, overbroad, stale, or unverifiable",
    "decision heuristics, failure modes, and verification signals",
    "mark a corpus gap"
  ]) {
    if (!block.includes(required)) {
      fail(`Agent template ${agent.name} world-class specialist upgrade must include: ${required}`);
    }
  }
  const primaryUse = normalizeSentence(agent.primaryUse);
  if (!block.includes(primaryUse)) {
    fail(`Agent template ${agent.name} world-class specialist upgrade must include primaryUse text.`);
  }
  const boundary = lowerFirst(agent.mustNot);
  if (!new RegExp(`do not\\s+${escapeRegExp(boundary)}`, "i").test(block)) {
    fail(`Agent template ${agent.name} world-class specialist upgrade must negate mustNot boundary with "do not ${boundary}".`);
  }
}

if (!fs.existsSync(catalogPath)) {
  fail("Missing catalog/agents.json");
} else {
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  } catch (error) {
    fail(`catalog/agents.json must be parseable JSON: ${error.message}`);
  }

  if (catalog) {
    if (!catalog.officialReference?.startsWith("https://developers.openai.com/codex/config-reference")) {
      fail("catalog/agents.json must point at the official Codex config reference.");
    }
    if (catalog.defaults?.model !== "gpt-6-luna") fail("catalog/agents.json defaults.model must stay gpt-6-luna.");
    const teamMaxWorkers = JSON.parse(fs.readFileSync(path.join(root, "catalog", "subscription-team-mode.json"), "utf8")).workers.maxWorkers;
    if (!Number.isInteger(catalog.defaults?.maxThreads) || catalog.defaults.maxThreads < teamMaxWorkers) fail(`catalog/agents.json defaults.maxThreads must be at least the team-run maxWorkers (${teamMaxWorkers}).`);
    if (catalog.defaults?.maxDepth !== 2) fail("catalog/agents.json defaults.maxDepth must stay 2 for bounded coordinator-to-worker delegation.");
    if (catalog.defaults?.jobMaxRuntimeSeconds !== 3600) {
      fail("catalog/agents.json defaults.jobMaxRuntimeSeconds must stay 3600.");
    }
    if (!Array.isArray(catalog.agents) || catalog.agents.length === 0) {
      fail("catalog/agents.json must define a non-empty agents array.");
    }

    // A missing or malformed worker model would let role files drop their
    // model line unnoticed and would be written raw into agent frontmatter.
    for (const target of ["codex", "claude"]) {
      const value = catalog.workerModels?.[target];
      if (typeof value !== "string" || !/^[A-Za-z0-9._:-]+$/.test(value)) {
        fail(`catalog/agents.json workerModels.${target} must be a non-empty model name of letters, digits, '.', '_', ':' or '-'.`);
      }
    }

    const catalogNames = new Set();
    const workerProfile = catalog.workerApprovalProfile;
    if (workerProfile?.approvalPolicy !== "on-request"
      || workerProfile?.approvalsReviewer !== "auto_review"
      || workerProfile?.sandboxMode !== "workspace-write"
      || workerProfile?.rules !== "rules/default.rules") {
      fail("Agent catalog must define the workspace-write, on-request, auto-reviewed worker approval profile.");
    }
    if (catalog.knowledgePolicy?.agentReference !== "name"
      || catalog.knowledgePolicy?.runtimeInjection !== false
      || catalog.knowledgePolicy?.privateAgentSpaceMemory !== "excluded") {
      fail("Agent catalog must keep knowledge name-bound, metadata-only, and private AgentSpace memory excluded.");
    }
    const roleAssignments = new Map();
    const rolesById = new Map();
    for (const role of catalog.coordinatorDomains || []) {
      if (!/^(backend|devops|leadership|product|qa|ui|marketing)$/.test(role.id || "")) {
        fail(`Unsupported AgentSpace role id: ${role.id}`);
      }
      if (rolesById.has(role.id)) fail(`Duplicate AgentSpace role id: ${role.id}`);
      rolesById.set(role.id, role);
      for (const name of role.specialists || []) {
        if (roleAssignments.has(name)) fail(`AgentSpace specialist assigned more than once: ${name}`);
        roleAssignments.set(name, role.id);
      }
    }
    for (const agent of catalog.agents || []) {
      if (!agent.name || !/^[A-Za-z0-9_.-]+$/.test(agent.name)) {
        fail(`Agent must declare a valid name: ${agent.name}`);
        continue;
      }
      if (catalogNames.has(agent.name)) fail(`Duplicate agent name: ${agent.name}`);
      catalogNames.add(agent.name);
      if (!roleAssignments.has(agent.name)) fail(`Agent missing AgentSpace role ownership: ${agent.name}`);
      for (const key of [
        "category",
        "description",
        "configFile",
        "sandboxMode",
        "modelSelection",
        "modelReasoningEffort",
        "neverOverrideUserProfile",
        "risk",
        "defaultReason",
        "primaryUse",
        "mustNot"
      ]) {
        if (!agent[key]) fail(`Agent ${agent.name} must declare ${key}.`);
      }
      if (agent.configFile !== `agents/${agent.name}.toml`) {
        fail(`Agent ${agent.name} configFile must be agents/${agent.name}.toml.`);
      }
      if (!allowedSandboxModes.has(agent.sandboxMode)) {
        fail(`Agent ${agent.name} has unsupported sandboxMode: ${agent.sandboxMode}`);
      }
      if (!allowedModelSelections.has(agent.modelSelection)) {
        fail(`Agent ${agent.name} has unsupported modelSelection: ${agent.modelSelection}`);
      }
      checkClaudeRuntime(agent);
      if (!allowedReasoningEfforts.has(agent.modelReasoningEffort)) {
        fail(`Agent ${agent.name} has unsupported modelReasoningEffort: ${agent.modelReasoningEffort}`);
      }
      if (agent.neverOverrideUserProfile !== true) {
        fail(`Agent ${agent.name} must preserve the active user profile.`);
      }
      if (agent.sandboxMode === "read-only" && /modify|edit|write/i.test(agent.defaultReason || "")) {
        fail(`Agent ${agent.name} read-only defaultReason must not imply writes.`);
      }

      const template = readAgentTemplate(agent.configFile);
      if (template) {
        if (/^\s*\[agents\]/m.test(template)) fail(`Agent ${agent.name} must preserve interactive capacity; team worker limits belong in spawn overrides.`);
        if (readTomlString(template, "approval_policy") !== "on-request") {
          fail(`Agent template approval_policy must stay on-request for ${agent.name}.`);
        }
        if (readTomlString(template, "name") !== agent.name) {
          fail(`Agent template name drift for ${agent.name}.`);
        }
        if (readTomlString(template, "description") !== agent.description) {
          fail(`Agent template description drift for ${agent.name}.`);
        }
        // Both CLIs pick a role by this text, so it states the trigger.
        if (agent.description.length > 300) fail(`Agent ${agent.name} description must stay within 300 characters.`);
        if (!/Use proactively (?:when|before|for|after) /.test(agent.description)) {
          fail(`Agent ${agent.name} description must say when to use it ("Use proactively when ...").`);
        }
        if (Object.hasOwn(agent, "templateDescription")) fail(`Agent ${agent.name} carries templateDescription; one description text is used everywhere.`);
        validatePreloadSkill(agent, template);
        const nicknameCandidates = readTomlStringArray(template, "nickname_candidates");
        if (!nicknameCandidates || nicknameCandidates.length < 3) {
          fail(`Agent template ${agent.name} must include at least three nickname_candidates.`);
        } else {
          if (new Set(nicknameCandidates).size !== nicknameCandidates.length) {
            fail(`Agent template ${agent.name} nickname_candidates must be unique.`);
          }
          for (const nickname of nicknameCandidates) {
            // Codex ignores the whole role file when a nickname has a non-ASCII letter.
            if (!/^[A-Za-z0-9 _-]+$/.test(nickname)) {
              fail(`Agent template ${agent.name} has invalid nickname_candidate: ${nickname}`);
            }
          }
        }
        const templateModel = readTomlString(template, "model");
        if (agent.modelSelection === "auto") {
          if (templateModel) fail(`Agent template must not pin model when modelSelection is auto for ${agent.name}.`);
        } else if (agent.modelSelection === "worker") {
          if (templateModel !== catalog.workerModels?.codex) fail(`Agent template ${agent.name} must use the catalog worker model ${catalog.workerModels?.codex}.`);
        } else if (templateModel !== catalog.defaults.model) {
          fail(`Agent template model drift for ${agent.name}.`);
        }
        if (readTomlString(template, "sandbox_mode") !== agent.sandboxMode) {
          fail(`Agent template sandbox_mode drift for ${agent.name}.`);
        }
        const templateReasoningEffort = readTomlString(template, "model_reasoning_effort");
        if (agent.modelReasoningEffort === "auto") {
          if (templateReasoningEffort) {
            fail(`Agent template must not pin model_reasoning_effort when modelReasoningEffort is auto for ${agent.name}.`);
          }
        } else if (templateReasoningEffort !== agent.modelReasoningEffort) {
          fail(`Agent template model_reasoning_effort drift for ${agent.name}.`);
        }
        const webSearch = readTomlString(template, "web_search") === "live";
        if (webSearch !== Boolean(agent.webSearch)) {
          fail(`Agent template web_search drift for ${agent.name}.`);
        }
        if (!/developer_instructions\s*=\s*"""/.test(template)) {
          fail(`Agent template must include developer_instructions for ${agent.name}.`);
        }
        const requiredRoleSections = [
          ["Authority metadata contract:", "authority metadata contract"],
          ["Expertise signal contract:", "expertise signal contract"],
          ["World-class specialist upgrade:", "world-class specialist upgrade"],
          ["Source refresh protocol:", "source refresh protocol"],
          ["Cross-repo transfer protocol:", "cross-repo transfer protocol"],
          ["Research synthesis protocol:", "research synthesis protocol"],
          ["Adversarial validation protocol:", "adversarial validation protocol"],
          ["Source currency protocol:", "source currency protocol"],
          ["Corpus expansion protocol:", "corpus expansion protocol"],
          ["Expert calibration protocol:", "expert calibration protocol"],
          ["Evidence output contract:", "evidence output contract"],
          ["Tool and delegation routing:", "tool and delegation routing"],
          ["Verification checklist:", "verification checklist"],
          ["Escalation and refusal guardrails:", "escalation and refusal guardrails"],
          ["Primary reference anchors:", "primary reference anchors"],
          ["Senior blind-spot checks:", "senior blind-spot checks"],
          ["Decision thresholds:", "decision thresholds"],
          ["Handoff payload contract:", "handoff payload contract"],
          ["Evidence grading rubric:", "evidence grading rubric"],
          ["Invocation intake checklist:", "invocation intake checklist"],
          ["Corpus acquisition map:", "corpus acquisition map"]
        ];
        for (const [needle, label] of requiredRoleSections) {
          const occurrences = countOccurrences(template, needle);
          if (occurrences !== 1) {
            fail(`Agent template must include exactly one ${label} for ${agent.name}; found ${occurrences}.`);
          }
        }
        validateWorldClassBlock(agent, template);
        const sourceBackedItems = countOccurrences(template, "[Source:");
        if (sourceBackedItems < minimumSourceBackedItems) {
          fail(`Agent template ${agent.name} must include at least ${minimumSourceBackedItems} source-backed instruction items; found ${sourceBackedItems}.`);
        }
        const distinctSourceMarkers = collectSourceMarkers(template);
        if (distinctSourceMarkers.size < minimumDistinctSourceMarkers) {
          fail(`Agent template ${agent.name} must include at least ${minimumDistinctSourceMarkers} distinct source markers; found ${distinctSourceMarkers.size}.`);
        }
        if (/danger-full-access|approval_policy\s*=\s*"never"|GITHUB_TOKEN|GH_TOKEN|OPENAI_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_API_KEY|GOOGLE_CLIENT_SECRET|GOOGLE_CLIENT_ID/.test(template)) {
          fail(`Agent template contains forbidden unsafe setting or token name: ${agent.name}.`);
        }
      }
    }
    for (const name of roleAssignments.keys()) {
      if (!catalogNames.has(name)) fail(`AgentSpace role references unknown specialist: ${name}`);
    }

    const coordinationPolicy = catalog.coordinationPolicy;
    if (coordinationPolicy?.maxDelegationDepth !== 2
      || coordinationPolicy?.maxWorkersPerCoordinator !== 4
      || coordinationPolicy?.peerCommunication !== "parent-routed-handoff"
      || coordinationPolicy?.workerDelegation !== "prohibited"
      || coordinationPolicy?.privateContext !== "excluded") {
      fail("Coordinator policy must keep depth-two, bounded, parent-routed, private-context-excluded orchestration.");
    }
    if (!Array.isArray(catalog.coordinators) || catalog.coordinators.length !== rolesById.size) {
      fail("Coordinator catalog must define exactly one coordinator for every AgentSpace role.");
    }
    const coordinatorNames = new Set();
    const coordinatorRoles = new Set();
    for (const coordinator of catalog.coordinators || []) {
      if (!/^[A-Za-z0-9_.-]+_coordinator$/.test(coordinator.name || "")) {
        fail(`Coordinator must declare a valid _coordinator name: ${coordinator.name}`);
        continue;
      }
      if (coordinatorNames.has(coordinator.name)) fail(`Duplicate coordinator name: ${coordinator.name}`);
      coordinatorNames.add(coordinator.name);
      if (coordinatorRoles.has(coordinator.roleId)) fail(`Duplicate coordinator role: ${coordinator.roleId}`);
      coordinatorRoles.add(coordinator.roleId);
      const role = rolesById.get(coordinator.roleId);
      if (!role) fail(`Coordinator references unsupported role: ${coordinator.roleId}`);
      if (!coordinator.description || coordinator.configFile !== `agents/${coordinator.name}.toml`) {
        fail(`Coordinator ${coordinator.name} must declare description and matching configFile.`);
      }
      if (coordinator.description.length > 300) fail(`Coordinator ${coordinator.name} description must stay within 300 characters.`);
      if (!coordinator.description.startsWith("Use only for an explicit coordination-board task")) {
        fail(`Coordinator ${coordinator.name} description must start with "Use only for an explicit coordination-board task".`);
      }
      validatePreloadSkill(coordinator, readAgentTemplate(coordinator.configFile));
      if (!Array.isArray(coordinator.workers) || coordinator.workers.length < 1 || coordinator.workers.length > (coordinationPolicy?.maxWorkersPerCoordinator || 4)) {
        fail(`Coordinator ${coordinator.name} must own a bounded worker group.`);
      }
      if (JSON.stringify([...(coordinator.workers || [])].sort()) !== JSON.stringify([...(role?.specialists || [])].sort())) {
        fail(`Coordinator ${coordinator.name} workers must exactly match AgentSpace role ${coordinator.roleId}.`);
      }
      const template = readAgentTemplate(coordinator.configFile);
      if (!template) continue;
      if (readTomlString(template, "name") !== coordinator.name
        || readTomlString(template, "description") !== coordinator.description
        || readTomlString(template, "approval_policy") !== "on-request"
        || readTomlString(template, "sandbox_mode") !== "read-only") {
        fail(`Coordinator template contract drift for ${coordinator.name}.`);
      }
      const nicknames = readTomlStringArray(template, "nickname_candidates");
      if (!nicknames || nicknames.length < 3 || new Set(nicknames).size !== nicknames.length) {
        fail(`Coordinator ${coordinator.name} must have three unique nickname_candidates.`);
      } else if (nicknames.some((nickname) => !/^[A-Za-z0-9 _-]+$/.test(nickname))) {
        fail(`Coordinator ${coordinator.name} nickname_candidates must use ASCII letters, digits, spaces, hyphens, or underscores.`);
      }
      for (const required of [
        "Do not delegate to another coordinator or create nested worker trees.",
        "A worker may not delegate further.",
        "the parent routes peer consultation",
        "AgentSpace private memory, sessions, credentials, or machine-local context",
        "Work only on the user's explicit request",
        "Discover relevant repository evidence",
        "write a small Definition of Done",
        "real, relevant verification",
        "Do not create Task Board work",
        "commit, push, publish, or deploy"
      ]) {
        if (!template.includes(required)) fail(`Coordinator ${coordinator.name} missing orchestration guardrail: ${required}`);
      }
      // Coordinators run on the catalog worker model like specialists; any other
      // model, a reasoning pin, or an unsafe setting stays forbidden.
      if (readTomlString(template, "model") !== catalog.workerModels?.codex) {
        fail(`Coordinator ${coordinator.name} must use the catalog worker model ${catalog.workerModels?.codex}.`);
      }
      if (!["low", "medium", "high"].includes(coordinator.modelReasoningEffort) || readTomlString(template, "model_reasoning_effort") !== coordinator.modelReasoningEffort) {
        fail(`Coordinator ${coordinator.name} must pin model_reasoning_effort to its catalog modelReasoningEffort.`);
      }
      checkClaudeRuntime(coordinator);
      if (/danger-full-access|approval_policy\s*=\s*"never"|\.agentspace[\\/]|MEMORY\.md|auth\.json|sessions[\\/]/i.test(template)) {
        fail(`Coordinator ${coordinator.name} contains a forbidden pin, unsafe setting, or private-context reference.`);
      }
    }

    const templateNames = fs.existsSync(agentDir)
      ? fs.readdirSync(agentDir).filter((file) => file.endsWith(".toml")).map((file) => path.basename(file, ".toml"))
      : [];
    const runtimeNames = new Set([...catalogNames, ...coordinatorNames]);
    for (const name of templateNames) {
      if (!runtimeNames.has(name)) fail(`Agent template missing from catalog: ${name}`);
    }
    for (const name of runtimeNames) {
      if (!templateNames.includes(name)) fail(`Catalog agent missing template file: ${name}`);
    }

    for (const configFile of configFiles) {
      const text = read(configFile);
      const blocks = parseAgentBlocks(text);
      const configNames = new Set(blocks.keys());

      // On by default and deprecated in Codex: writing it only adds a startup warning.
      if (/^\s*multi_agent\s*=/m.test(text)) fail(`${configFile} must not set the deprecated features.multi_agent key.`);
      validateTextContains(configFile, text, 'approval_policy = "on-request"');
      validateTextContains(configFile, text, 'approvals_reviewer = "auto_review"');
      validateTextContains(configFile, text, 'sandbox_mode = "workspace-write"');
      { const threads = Number(/^max_threads\s*=\s*(\d+)\s*$/m.exec(text)?.[1]); const teamMaxWorkers = JSON.parse(fs.readFileSync(path.join(root, "catalog", "subscription-team-mode.json"), "utf8")).workers.maxWorkers; if (!(threads >= teamMaxWorkers)) fail(`${configFile} max_threads must be at least the team-run maxWorkers (${teamMaxWorkers}).`); }
      validateTextContains(configFile, text, "max_depth = 2");
      validateTextContains(configFile, text, "job_max_runtime_seconds = 3600");
      if (/\[apps\._default\][\s\S]*?\ndefault_tools_enabled\s*=/.test(text)) {
        fail(`${configFile} must not use apps._default.default_tools_enabled; Codex strict config rejects it.`);
      }
      if (/^s*sandbox_private_desktops*=/m.test(text)) {
        fail(`${configFile} must not use windows.sandbox_private_desktop; Codex 0.156 strict config rejects it.`);
      }

      for (const name of runtimeNames) {
        if (!configNames.has(name)) fail(`${configFile} missing agent block for ${name}.`);
      }
      for (const name of configNames) {
        if (!runtimeNames.has(name)) fail(`${configFile} has agent block not present in catalog: ${name}.`);
      }
      for (const agent of catalog.agents || []) {
        const block = blocks.get(agent.name);
        if (!block) continue;
        if (readTomlString(block, "description") !== agent.description) {
          fail(`${configFile} description drift for ${agent.name}.`);
        }
        if (readTomlString(block, "config_file") !== agent.configFile) {
          fail(`${configFile} config_file drift for ${agent.name}.`);
        }
      }
      for (const coordinator of catalog.coordinators || []) {
        const block = blocks.get(coordinator.name);
        if (!block) continue;
        if (readTomlString(block, "description") !== coordinator.description
          || readTomlString(block, "config_file") !== coordinator.configFile) {
          fail(`${configFile} coordinator block drift for ${coordinator.name}.`);
        }
      }
    }
  }
}

// Team protocol: a worker never spawns and names a needed role instead, and a
// role's first nickname (its display name) is unique, so "QA Lead" means one role.
{
  const teamCatalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const workerLine = "You are a worker: never spawn agents.";
  const firstNicknames = new Map();
  for (const role of [...(teamCatalog.agents || []), ...(teamCatalog.coordinators || [])]) {
    const file = path.join(agentDir, `${role.name}.toml`);
    if (!fs.existsSync(file)) continue;
    const template = fs.readFileSync(file, "utf8");
    const isWorker = (teamCatalog.agents || []).includes(role);
    if (isWorker && !template.includes(workerLine)) fail(`Worker ${role.name} must say "${workerLine}"`);
    if (isWorker && /^- Delegate /m.test(template)) fail(`Worker ${role.name} must escalate, not "Delegate", to another role.`);
    const first = readTomlStringArray(template, "nickname_candidates")?.[0];
    if (first && firstNicknames.has(first)) fail(`Roles ${firstNicknames.get(first)} and ${role.name} share the display name "${first}".`);
    if (first) firstNicknames.set(first, role.name);
  }
}

if (failures.length > 0) {
  console.error("Agent config validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const validatedCatalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const specialistCount = validatedCatalog.agents.length;
const coordinatorCount = (validatedCatalog.coordinators || []).length;
console.log(`Agent config validation passed. Checked ${coordinatorCount} coordinators and ${specialistCount} specialist workers across ${configFiles.length} configs.`);

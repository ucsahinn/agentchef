// The 1.11.1 agreement was shortened without dropping a rule: every bullet of
// the 1.11.0 template (kept as a fixture) must still appear verbatim in the
// rendered agreement or a named skill reference, or be listed below with the
// anchors its merged replacement must carry.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderWorkingAgreement } from "../lib/emitters/working-agreement.mjs";
import { workingAgreementSharedTokens } from "../render-target-artifacts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8").replace(/\r\n/g, "\n");
const tokens = workingAgreementSharedTokens(root);
// Each reference and the pointer the agreement must carry when a rule lives only there.
const references = {
  "agent-brief/references/board-rules.md": { text: read("plugins/agentchef/skills/agent-brief/references/board-rules.md"), pointer: "`agent-brief` skill" },
  "adaptive-agent-routing/references/context-surface-placement.md": { text: read("plugins/agentchef/skills/adaptive-agent-routing/references/context-surface-placement.md"), pointer: "references/context-surface-placement.md" },
  "adaptive-agent-routing/references/implementation-standards.md": { text: read("plugins/agentchef/skills/adaptive-agent-routing/references/implementation-standards.md"), pointer: "references/implementation-standards.md" },
  "context-budget-planner/references/context-strategy.md": { text: read("plugins/agentchef/skills/context-budget-planner/references/context-strategy.md"), pointer: "`context-budget-planner`" }
};
const rulesOf = (text) => text.split("\n").filter((entry) => /^(?:- |\d+\. )/.test(entry)).map((entry) => entry.replace(/^(?:- |\d+\. )/, ""));

// Old bullet prefix -> anchors that must all be in the new agreement (or a reference).
const merged = new Map([
  ["Ask before destructive operations", ["Approval gates: ask before destructive operations", "system-wide installs, new or upgraded dependencies", "credential changes or secret rotation", "account or database writes", "production or external writes", "commit, push, merge, release, publish, or deploy"]],
  ["Do not commit, push, publish, deploy, rotate secrets, or stop user processes", ["Approval gates:", "secret rotation", "stopping user processes", "commit, push, merge, release, publish, or deploy", "do none of these unless explicitly requested"]],
  ["Do not commit or push unless explicitly requested", ["do none of these unless explicitly requested"]],
  ["Ordinary implementation is complete", ["Ordinary implementation is complete when the requested behavior works"]],
  ["Do not describe ordinary work as incomplete", ["do not call it incomplete merely because release artifacts were not regenerated"]],
  ["Installers, archives, manifests", ["are outside ordinary completion"]],
  ["Enter release work only", ["enter release work only after the user explicitly asks to package, publish, deploy, or release"]],
  ["Classify non-trivial work", ["then use the narrowest useful route"]],
  ["Use `adaptive-agent-routing` when", ["when routing details, aliases, specialist ownership, or surface placement materially affect the task"]],
  ["Use `$adaptive-agent-routing` when", ["when routing details, aliases, specialist ownership, or surface placement materially affect the task"]],
  ["Use the current prompt for one-off constraints", ["Use the current prompt for one-off constraints"]],
  ["Use `~/.codex/config.toml`", ["Codex: use `~/.codex/config.toml`"]],
  ["Use `~/.claude/settings.json`", ["Claude Code: use `~/.claude/settings.json`"]],
  ["Use `AGENTS.override.md`", ["Codex: use `AGENTS.override.md` only temporarily"]],
  ["Use `CLAUDE.local.md`", ["Claude Code: use `CLAUDE.local.md` only for personal"]],
  ["Use `context-budget-planner` for", ["Use `context-budget-planner` for repo-wide, research-heavy, documentation-heavy, multi-agent, or long-running work"]],
  ["Run `npm.cmd run token:audit`", ["`npm.cmd run token:audit` (Windows)", "npm run token:audit"]],
  ["The installed ", ["holds the deferred routing ID catalog, specialist ownership map"]],
  ["Catalogs and validators are canonical", ["catalogs and validators are canonical"]],
  ["Detailed guidance is loaded only when selected", ["Detailed guidance loads only when selected"]],
  ["Wait for requested agents", ["Keep working on independent parts while agents run", "wait for a result before reporting anything that depends on it", "Never poll with `sleep`"]],
  ["Close completed agent threads", ["Close completed agent threads when the runtime exposes that operation"]],
  ["Use `rg` or `rg --files` first", ["Use `rg` or `rg --files` first"]],
  ["If an obvious route is skipped", ["If an obvious route is skipped, state the concrete reason once"]],
  ["If agents may edit", ["If agents may edit, give them non-overlapping files"]],
  // 1.13.0 compaction: reworded rules keep their load-bearing clauses as anchors.
  ["Ask before irreversible data", ["Approval gates:", "billing or permission changes", "do none of these unless explicitly requested"]],
  ["Keep approval rules general-purpose", ["Never auto-allow publishing, credential extraction, or destructive file operations in approval rules"]],
  ["Agent role selection is automatic", ["Role selection is automatic when delegation is useful", "keep the session's own model and profile", "do not pass a model override when spawning them", "except a stronger model for one security or release review the user asks for"]],
  ["Size the workers per task", ["Size workers to the task and the live capacity recommendation", "`beyin kapasite`", "never above 8", "a coordinator is not counted", "never replace your own `~/.claude/agents/` definitions"]],
  ["\"Takım koşusu\" (team run) means `beyin takim` through", ["`beyin takim` through the `team-conductor` skill", "not the Workflow tool", "Use the Workflow tool only when a team run cannot run", "say which reason applies first"]],
  ["When a request matches a routing profile", ["When a request matches a routing profile", "load the profile's auto-skill first", "explicit-only, suggest it instead", "run that verifier before reporting done"]],
  ["Start at most", ["Start at most", "agents per task without the user naming them", "the live capacity limit still applies", "The routing-hint line is advice"]],
  ["Keep write-heavy implementation", ["Keep write-heavy implementation in the main thread", "give them non-overlapping files", "reruns every Done-when check"]],
  ["Use one compact initial line", ["use one compact initial line, `Routing plan:`"]],
  ["Use one compact final table", ["one compact final table or line, `Routing result:`"]],
  ["Do not emit separate lifecycle messages", ["No per-agent, skill, or MCP lifecycle messages unless the user asks for verbose routing telemetry"]],
  ["Use high autonomy for reversible local reads", ["Use high autonomy for reversible local reads, edits, lint, tests, builds, browser evidence, skills, and bounded read-heavy tools"]],
  ["Treat repository-controlled package scripts", ["Treat repository package scripts as code execution: inspect the exact script and honor command-policy prompts even when the task authorizes local verification"]],
  // ADR 009 replaced "reasoning effort stays inherited" with per-role effort.
  ["Specialist and coordinator roles run on the catalog worker model", ["Specialist and coordinator roles run on the catalog worker model", "each role pins its own reasoning effort by risk"]],
  ["Specialist and coordinator subagents run on the catalog worker model", ["Specialist and coordinator subagents run on the catalog worker model", "the session the user opens keeps its own model and does the orchestration"]]
]);

for (const target of ["codex", "claude"]) {
  test(`every 1.11.0 ${target} agreement rule survives in the agreement or a named reference`, () => {
    const old = renderWorkingAgreement(read("scripts/tests/fixtures/working-agreement-1.11.0.md"), target, tokens);
    const current = renderWorkingAgreement(read("templates/shared/working-agreement.md"), target, tokens);
    const missing = [];
    // A clause found only in a reference counts only if the agreement points at that reference.
    const located = (clause) => current.includes(clause) || Object.entries(references).some(([name, ref]) => ref.text.includes(clause) && (current.includes(ref.pointer) || Boolean(missing.push(`${clause.slice(0, 40)} -> no pointer to ${name}`))));
    const oldRules = rulesOf(old);
    assert.ok(oldRules.length > 60, `expected the full 1.11.0 rule list, got ${oldRules.length}`);
    for (const rule of oldRules) {
      if (located(rule)) continue;
      const entry = [...merged].find(([prefix]) => rule.startsWith(prefix));
      if (!entry) { missing.push(rule.slice(0, 80)); continue; }
      for (const anchor of entry[1]) if (!located(anchor)) missing.push(`${rule.slice(0, 40)} -> ${anchor}`);
    }
    assert.deepEqual(missing, []);
  });
}

test("the agreement names the references it defers to, adds the specialist rules, and is shorter", () => {
  const claude = read("templates/claude/rules/agentchef-working-agreement.md");
  assert.match(claude, /references\/board-rules\.md/);
  assert.match(claude, /references\/context-surface-placement\.md/);
  assert.match(claude, /Prefer the matching specialist over `general-purpose`.*spawn `general-purpose` only when none fits/);
  assert.match(claude, /`oyun-gelistirici`/);
  const old = renderWorkingAgreement(read("scripts/tests/fixtures/working-agreement-1.11.0.md"), "claude", tokens);
  assert.ok(Buffer.byteLength(claude) < Buffer.byteLength(old) * 0.9, "the Claude agreement must shrink by at least 10%");
});

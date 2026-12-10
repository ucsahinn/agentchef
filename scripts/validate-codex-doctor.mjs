#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const failures = [];

function fail(message) {
  failures.push(message);
}

const result = spawnSync(process.execPath, ["scripts/codex-doctor.mjs", "--json", "--redact-paths"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
  timeout: 60000,
  windowsHide: true
});

if (result.error) {
  fail(`codex doctor validation could not run: ${result.error.message}`);
} else if (result.status !== 0) {
  fail(`codex doctor exited ${result.status}: ${(result.stderr || result.stdout).trim()}`);
}

let report;
if (failures.length === 0) {
  try {
    report = JSON.parse(result.stdout);
  } catch (error) {
    fail(`codex doctor did not emit parseable JSON: ${error.message}`);
  }
}

if (report) {
  if (report.teamMode?.contract?.status !== "ok") {
    fail("codex doctor must report a passing team-mode.contract check; fix: run npm run render:targets, then node scripts/validate-subscription-team-mode.mjs.");
  }
  // Team workers are every cataloged agent plus the team-only domain roles.
  const teamWorkerRoleCount =
    JSON.parse(fs.readFileSync("catalog/agents.json", "utf8")).agents.length +
    Object.keys(JSON.parse(fs.readFileSync("catalog/subscription-team-mode.json", "utf8")).workers?.domainRoles || {}).length;
  if (report.teamMode?.contract?.roleTomlCount !== teamWorkerRoleCount) {
    fail("codex doctor team-mode.contract must validate each cataloged role TOML.");
  }
  if (report.schemaVersion !== "agentchef.doctor.v1") {
    fail("codex doctor schemaVersion drifted.");
  }
  if (report.status !== "ok") {
    fail(`codex doctor status must be ok, got ${report.status}; fix: run node scripts/codex-doctor.mjs and resolve the first failing check.`);
  }
  if (report.repo?.private !== true) {
    fail("codex doctor must report package private=true.");
  }
  if ((report.agents?.count || 0) < 20) {
    fail("codex doctor must cover the expanded specialist-agent set.");
  }
  if ((report.agents?.liveResearchCount || 0) < 5) {
    fail("codex doctor must report live-research-capable specialists.");
  }
  if ((report.mcp?.count || 0) < 14) {
    fail("codex doctor must cover the MCP catalog.");
  }
  if ((report.skills?.installableCount || 0) < 15) {
    fail("codex doctor must cover installable curated skills.");
  }
  if ((report.skills?.directInstallCount || 0) < 3) {
    fail("codex doctor must cover managed direct skills.");
  }
  if (report.skills?.lockEntries !== report.skills?.installableCount) {
    fail("codex doctor lockEntries must match installableCount; fix: add or remove the matching entry in catalog/skills-lock.json.");
  }
  if (report.docs?.languages !== 2) {
    fail("codex doctor must report the complete English and Turkish operator-doc matrix.");
  }
  if ((report.docs?.missing || []).length > 0) {
    fail("codex doctor must not report missing localized docs; fix: add the missing .tr.md twin named in `node scripts/codex-doctor.mjs --json`.");
  }
  if ((report.installPlan?.globalWriteOperations || 0) === 0) {
    fail("codex doctor must identify install-plan global-write operations.");
  }
  if (report.globalTargets?.inspected !== false) {
    fail("codex doctor validation should not inspect user-global state by default.");
  }
}

if (failures.length > 0) {
  console.error("Codex doctor validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Codex doctor validation passed.");

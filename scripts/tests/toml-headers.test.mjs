import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tempDir } from "./fixtures/temp-dir.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const merger = path.join(root, "scripts", "merge-codex-config.mjs");

function merge(templateText, destinationText, extra = []) {
  const dir = tempDir("agentchef-toml-");
  const template = path.join(dir, "template.toml");
  const destination = path.join(dir, "config.toml");
  fs.writeFileSync(template, templateText);
  fs.writeFileSync(destination, destinationText);
  const run = spawnSync(process.execPath, [merger, template, destination, "--json", ...extra], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return { report: JSON.parse(run.stdout), text: fs.readFileSync(destination, "utf8") };
}

const template = [
  "[features]",
  "hooks = true",
  "",
  "[mcp_servers.context7]",
  'command = "npx"',
  "enabled = false",
  ""
].join("\n");

test("a table header with a trailing comment is still a table", () => {
  const destination = [
    "[features] # mine",
    "hooks = true",
    "",
    "[mcp_servers.context7]",
    'command = "npx"',
    "enabled = false",
    ""
  ].join("\n");
  const { report, text } = merge(template, destination);
  assert.deepEqual(report.addedTables, [], "features is present, so it must not be appended again");
  assert.equal((text.match(/^\s*\[features\]/gm) || []).length, 1, "no duplicate [features] table");
});

test("a user table after a managed table is not folded into it during a sync", () => {
  const destination = [
    "[features]",
    "hooks = true",
    "",
    "[mcp_servers.context7]",
    'command = "npx-old"',
    "enabled = false",
    "",
    "[mcp_servers.mine] # personal",
    'command = "mine"',
    ""
  ].join("\n");
  const { text } = merge(template, destination, ["--sync-managed-tables"]);
  assert.match(text, /\[mcp_servers\.mine\] # personal\ncommand = "mine"/, "the user's server survives the sync");
  assert.match(text, /\[mcp_servers\.context7\]\ncommand = "npx"\n/, "the managed table is synced");
});

test("an array of tables after a managed table is never folded into it", () => {
  const destination = [
    "[features]",
    "hooks = false",
    "",
    "[[skills.config]]",
    'path = "a"',
    ""
  ].join("\n");
  const { text } = merge(template, destination, ["--sync-managed-tables"]);
  assert.match(text, /\[\[skills\.config\]\]\npath = "a"/, "the array table survives");
  assert.match(text, /\[features\]\nhooks = true/, "the managed table is synced");
});

function mergeWithRetired(destinationText, retired, extra = []) {
  const dir = tempDir("agentchef-retired-");
  const templateFile = path.join(dir, "template.toml");
  const destination = path.join(dir, "config.toml");
  fs.writeFileSync(templateFile, template);
  fs.writeFileSync(destination, destinationText);
  fs.writeFileSync(path.join(dir, "retired-tables.json"), JSON.stringify({ tables: retired }));
  const run = spawnSync(process.execPath, [merger, templateFile, destination, "--json", ...extra], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return { report: JSON.parse(run.stdout), text: fs.readFileSync(destination, "utf8") };
}

const retiredBlock = '[mcp_servers.memory]\ncommand = "npx"\nenabled = false';
const retiredDigest = crypto.createHash("sha256").update(retiredBlock).digest("hex");
const withRetired = `${template}\n${retiredBlock}\n`;

test("a table AgentChef no longer ships is removed on sync when it is exactly what AgentChef wrote", () => {
  const { report, text } = mergeWithRetired(withRetired, { "mcp_servers.memory": [retiredDigest] }, ["--sync-managed-tables"]);
  assert.deepEqual(report.retiredRemovedTables, ["mcp_servers.memory"]);
  assert.doesNotMatch(text, /mcp_servers\.memory/);
  assert.match(text, /\[mcp_servers\.context7\]/, "other tables stay");
});

test("without a sync the retired table stays and is reported as pending", () => {
  const { report, text } = mergeWithRetired(withRetired, { "mcp_servers.memory": [retiredDigest] });
  assert.deepEqual(report.retiredPendingTables, ["mcp_servers.memory"]);
  assert.match(text, /mcp_servers\.memory/);
});

test("a retired table the user edited is kept and reported", () => {
  const edited = `${template}\n[mcp_servers.memory]\ncommand = "npx"\nenabled = true\n`;
  const { report, text } = mergeWithRetired(edited, { "mcp_servers.memory": [retiredDigest] }, ["--sync-managed-tables"]);
  assert.deepEqual(report.retiredUserModifiedTables, ["mcp_servers.memory"]);
  assert.match(text, /\[mcp_servers\.memory\]\ncommand = "npx"\nenabled = true/);
});

test("a second sync after a retirement changes nothing", () => {
  const first = mergeWithRetired(withRetired, { "mcp_servers.memory": [retiredDigest] }, ["--sync-managed-tables"]);
  const second = mergeWithRetired(first.text, { "mcp_servers.memory": [retiredDigest] }, ["--sync-managed-tables"]);
  assert.equal(second.text, first.text);
  assert.deepEqual(second.report.retiredRemovedTables, []);
});

test("a comment banner before the next table is not drift in the table above it", () => {
  const tmpl = ["[agents.a]", "description = \"a\"", "", "# Section note for b.", "[agents.b]", "description = \"b\"", ""].join("\n");
  // What a merge leaves after appending a table: its banner directly under the
  // previous table.
  const installed = ["[agents.a]", "description = \"a\"", "", "# AgentChef merged config blocks. Existing user-defined tables were preserved.", "[agents.b]", "description = \"b\"", ""].join("\n");
  const { report, text } = merge(tmpl, installed, ["--sync-managed-tables"]);
  assert.deepEqual(report.updatedManagedTables || [], [], "no table changes");
  assert.deepEqual(report.driftedManagedTables || [], []);
  assert.match(text, /# AgentChef merged config blocks/, "the banner stays");
  const second = merge(tmpl, text, ["--sync-managed-tables"]);
  assert.equal(second.text, text, "a second sync is a no-op");
});

test("a retired table still matches its digest when the next table's comment follows it", () => {
  const block = "[mcp_servers.memory]\ncommand = \"npx\"\nenabled = false";
  const withComment = `${block}\n\n# Optional graph-backed code intelligence.`;
  const digest = crypto.createHash("sha256").update(withComment).digest("hex");
  const { report, text } = mergeWithRetired(`${template}\n${withComment}\n[mcp_servers.other]\ncommand = "x"\n`, { "mcp_servers.memory": [digest] }, ["--sync-managed-tables"]);
  assert.deepEqual(report.retiredRemovedTables, ["mcp_servers.memory"]);
  assert.doesNotMatch(text, /mcp_servers\.memory/);
  assert.match(text, /# Optional graph-backed code intelligence\./, "the comment that belongs to the next table stays");
});

test("a quoted server name is the same table, not a second definition", () => {
  const destination = template.replace("[mcp_servers.context7]", '[mcp_servers."context7"]');
  const { text } = merge(template, destination);
  assert.equal(text.match(/^\[mcp_servers\./gm).length, 1);
});

test("a comment above the next table stays out of a generated profile", () => {
  const dir = tempDir("agentchef-toml-");
  const source = path.join(dir, "config.toml");
  const profile = path.join(dir, "profile.toml");
  fs.writeFileSync(source, '[mcp_servers.context7]\ncommand = "npx"\nenabled = false\n\n# mine\n[features]\nhooks = true\n');
  fs.writeFileSync(profile, "[mcp_servers.context7]\nenabled = true\n");
  const run = spawnSync(process.execPath, [merger, "--render-mcp-profile", "--source", source, "--template", profile, "--output", path.join(dir, "out.toml"), "--dry-run"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /enabled = true/);
  assert.doesNotMatch(run.stdout, /mine/);
});

const settings = [
  "[features]",
  "hooks = true",
  "memories = true",
  "apps = true",
  "",
  "[windows]",
  'sandbox = "elevated"',
  "",
  "[shell_environment_policy]",
  'inherit = "core"',
  'exclude = ["AWS_*", "*_TOKEN"]',
  ""
].join("\n");

test("a sync keeps the user's own settings and adds only what is new", () => {
  const destination = [
    "[features]",
    "memories = false # my choice",
    "prefer_mxc = true",
    "hooks = false",
    "",
    "[windows]",
    'sandbox = "unelevated"',
    ""
  ].join("\n");
  const { text } = merge(settings, destination, ["--sync-managed-tables"]);
  assert.match(text, /^\[features\]\nmemories = false # my choice\nprefer_mxc = true\nhooks = true\napps = true$/m);
  assert.match(text, /^sandbox = "unelevated"$/m);
  const again = merge(settings, text, ["--sync-managed-tables"]);
  assert.equal(again.text, text);
  assert.deepEqual(again.report.updatedManagedTables, [], "a kept choice is not drift");
});

test("a sync adds to the user's excluded variables and restores the inherit limit", () => {
  const destination = [
    settings.slice(0, settings.indexOf("[shell_environment_policy]")),
    "[shell_environment_policy]",
    'inherit = "all"',
    "exclude = [",
    '  "MY_PRIVATE_*", # "not an item"',
    "  'AWS_*',",
    "]",
    'set = { EDITOR = "vim" }',
    ""
  ].join("\n");
  const { text } = merge(settings, destination, ["--sync-managed-tables"]);
  assert.match(text, /^\[shell_environment_policy\]\ninherit = "core"\nexclude = \[\n  "MY_PRIVATE_\*", # "not an item"\n  'AWS_\*', "\*_TOKEN"\n\]\nset = \{ EDITOR = "vim" \}$/m);
});

test("a merged table never gets two names for one setting", () => {
  const tmpl = `${settings}\n[agents]\nmax_threads = 10\nmax_depth = 2\n`;
  const destination = `${settings}\n[agents]\nmax_concurrent_threads_per_session = 3\n`;
  const { text } = merge(tmpl, destination, ["--sync-managed-tables"]);
  assert.match(text, /^\[agents\]\nmax_concurrent_threads_per_session = 3\nmax_depth = 2$/m);
  assert.doesNotMatch(text, /max_threads/);
});

test("a config that hides variables with filters keeps them and gains AgentChef's, never exclude", () => {
  const forms = {
    inline: [settings.replace(/exclude = .*/, 'filters = { "MY_*" = "exclude" }'), /^filters = \{ "MY_\*" = "exclude", "AWS_\*" = "exclude", "\*_TOKEN" = "exclude" \}$/m],
    dotted: [settings.replace(/exclude = .*/, 'filters."MY_*" = "exclude"\nfilters."AWS_*" = "include"'), /^filters\."MY_\*" = "exclude"\nfilters\."AWS_\*" = "exclude"\nfilters\."\*_TOKEN" = "exclude"$/m],
    commented: [settings.replace(/exclude = .*/, `filters = { 'MY_VAR' = 'exclude', "A\\"B}" = "exclude", 'AWS_*' = 'include' } # 'OTHER' = 'exclude'`), /^filters = \{ 'MY_VAR' = 'exclude', "A\\"B\}" = "exclude", 'AWS_\*' = "exclude", "\*_TOKEN" = "exclude" \} # 'OTHER' = 'exclude'$/m],
    empty: [settings.replace(/exclude = .*/, "filters = {}"), /^filters = \{ "AWS_\*" = "exclude", "\*_TOKEN" = "exclude"\}$/m],
    table: ['[shell_environment_policy.filters]\n"MY_*" = "exclude"\n', /^\[shell_environment_policy\.filters\]\n"MY_\*" = "exclude"\n"AWS_\*" = "exclude"\n"\*_TOKEN" = "exclude"$/m]
  };
  for (const [form, [destination, expected]] of Object.entries(forms)) {
    const { text } = merge(settings, destination, ["--sync-managed-tables"]);
    assert.match(text, expected, form);
    assert.match(text, /^\[shell_environment_policy\]$/m, form);
    assert.doesNotMatch(text, /^exclude/m, form);
    assert.equal(merge(settings, text, ["--sync-managed-tables"]).text, text, `${form} is stable`);
  }
});

test("a header with brackets inside quotes ends the table before it", () => {
  const project = "[projects.'C:\\work\\[x]\\repo']\ntrust_level = \"trusted\"";
  const { text } = merge(template, `${project}\n\n[mcp_servers.context7]\ncommand = "old"\n\n${project.replace("[x]", "[y]")}\n`, ["--sync-managed-tables"]);
  assert.ok(text.startsWith(project), text);
  assert.ok(text.includes(project.replace("[x]", "[y]")), "the project after a synced table survives");
  assert.match(text, /^command = "npx"$/m);
});

test("a table defined without a header is not defined a second time", () => {
  const destination = 'features.memories = false\nwindows = { sandbox = "unelevated" }\n\n[mcp_servers]\nmine = { command = "x" }\n';
  const { report, text } = merge(`${settings}\n[mcp_servers.mine]\ncommand = "y"\n`, destination, ["--sync-managed-tables"]);
  assert.deepEqual(report.skippedTables, ["features", "windows", "mcp_servers.mine"]);
  assert.doesNotMatch(text, /^\[(?:features|windows|mcp_servers\.mine)\]/m);
  assert.match(text, /^\[shell_environment_policy\]$/m, "the others are still added");
});

test("a header inside a multi-line value is text, not a table", () => {
  const note = 'notes = """\n[features]\nhooks = false\n"""';
  const list = 'list = [\n["a"],\n]';
  const { report, text } = merge(settings, `${note}\n${list}\n\n[mine]\nx = 1\n`, ["--sync-managed-tables"]);
  assert.ok(text.startsWith(`${note}\n${list}\n\n[mine]\nx = 1`), text);
  assert.ok(report.addedTables.includes("features"));
});

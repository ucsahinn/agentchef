// Static scorecard for the plugin, its skills, agents and routing profiles.
// Pure computation over committed files: no clock, no network, no model call,
// so the result is reproducible and can be compared with evals/scorecard.json.
import fs from "node:fs";
import path from "node:path";

export const DESCRIPTION_MAX_CHARS = 1024;
// A skill or agent description must say when to use it.
const TRIGGER_WORDS = /\b(?:use|when|before|after|proactively|trigger|triggers)\b/i;

function readJson(root, relative) {
  return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
}

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (pair) fields[pair[1]] = pair[2].trim().replace(/^"(.*)"$/, "$1");
  }
  return fields;
}

function listFiles(directory, predicate) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter(predicate).sort();
}

function scoreSkills(root) {
  const skillsDirectory = path.join(root, "plugins", "agentchef", "skills");
  const names = listFiles(skillsDirectory, (entry) => fs.existsSync(path.join(skillsDirectory, entry, "SKILL.md")));
  const failures = [];
  for (const name of names) {
    const fields = frontmatter(fs.readFileSync(path.join(skillsDirectory, name, "SKILL.md"), "utf8"));
    const description = fields.description || "";
    if (fields.name !== name) failures.push(`${name}: frontmatter name must equal the directory name`);
    if (!description) failures.push(`${name}: description is missing`);
    else if (description.length > DESCRIPTION_MAX_CHARS) failures.push(`${name}: description is ${description.length} chars (max ${DESCRIPTION_MAX_CHARS})`);
    else if (!TRIGGER_WORDS.test(description)) failures.push(`${name}: description has no trigger words (use, when, before, after, proactively)`);
  }
  return { total: names.length, passing: names.length - new Set(failures.map((entry) => entry.split(":")[0])).size, failures };
}

function scoreAgents(root) {
  const agentsDirectory = path.join(root, "plugins", "agentchef", "agents");
  const files = listFiles(agentsDirectory, (entry) => entry.endsWith(".md"));
  const failures = [];
  for (const file of files) {
    const fields = frontmatter(fs.readFileSync(path.join(agentsDirectory, file), "utf8"));
    const label = file.replace(/\.md$/, "");
    if (!fields.model) failures.push(`${label}: model is missing`);
    if (!fields.effort) failures.push(`${label}: effort is missing`);
    if (!/^\d+$/.test(fields.maxTurns || "")) failures.push(`${label}: maxTurns is missing`);
    if (!fields.description || !TRIGGER_WORDS.test(fields.description)) failures.push(`${label}: description has no trigger words`);
  }
  return { total: files.length, passing: files.length - new Set(failures.map((entry) => entry.split(":")[0])).size, failures };
}

function scoreRouting(root) {
  const routing = readJson(root, "catalog/routing-profiles.json");
  const agentCatalog = readJson(root, "catalog/agents.json");
  const skillCatalog = readJson(root, "catalog/skills.json");
  const agentNames = new Set([...(agentCatalog.agents || []), ...(agentCatalog.coordinators || [])].map((agent) => agent.name));
  const pluginSkillsDirectory = path.join(root, "plugins", "agentchef", "skills");
  const skillNames = new Set([
    ...(skillCatalog.skills || []).map((skill) => skill.name),
    ...listFiles(pluginSkillsDirectory, (entry) => fs.existsSync(path.join(pluginSkillsDirectory, entry, "SKILL.md")))
  ]);
  const failures = [];
  for (const profile of routing.profiles) {
    const companionAgents = new Set(profile.companions?.agents || []);
    const companionSkills = new Set(profile.companions?.skills || []);
    for (const agent of profile.agents || []) if (!agentNames.has(agent) && !companionAgents.has(agent)) failures.push(`${profile.id}: agent ${agent} is not in the catalog`);
    for (const skill of profile.skills || []) if (!skillNames.has(skill) && !companionSkills.has(skill)) failures.push(`${profile.id}: skill ${skill} does not exist`);
    if (profile.autoSkill && !skillNames.has(profile.autoSkill) && !companionSkills.has(profile.autoSkill)) failures.push(`${profile.id}: autoSkill ${profile.autoSkill} does not exist`);
    if (!agentNames.has(profile.verifier)) failures.push(`${profile.id}: verifier ${profile.verifier} is not in the catalog`);
  }
  return {
    total: routing.profiles.length,
    autoVerify: routing.profiles.filter((profile) => profile.autoVerify === true).length,
    passing: routing.profiles.length - new Set(failures.map((entry) => entry.split(":")[0])).size,
    failures
  };
}

export function computeScorecard(root) {
  const skills = scoreSkills(root);
  const agents = scoreAgents(root);
  const routing = scoreRouting(root);
  const sections = { skills, agents, routing };
  const total = skills.total + agents.total + routing.total;
  const passing = skills.passing + agents.passing + routing.passing;
  return {
    schemaVersion: 1,
    descriptionMaxChars: DESCRIPTION_MAX_CHARS,
    ...sections,
    overall: { total, passing, score: total === 0 ? 0 : Math.round((passing / total) * 1000) / 1000 }
  };
}

export function renderScorecard(scorecard) {
  return `${JSON.stringify(scorecard, null, 2)}\n`;
}

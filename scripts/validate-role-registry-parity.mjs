#!/usr/bin/env node
// Keeps the Codex, Claude, and catalog role registries aligned. Claude role
// descriptions carry a display title and Turkish trigger suffix; the shared
// trigger description remains identical to the catalog and Codex TOML.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const get = (text, key) => text.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m"))?.[1];

const TURKISH_TO_ASCII = { ı: "i", İ: "I", ş: "s", Ş: "S", ğ: "g", Ğ: "G", ü: "u", Ü: "U", ö: "o", Ö: "O", ç: "c", Ç: "C" };
const foldTurkish = (value) => value.replace(/[ıİşŞğĞüÜöÖçÇ]/g, (letter) => TURKISH_TO_ASCII[letter]);

export function validateRoleRegistryParity(root) {
  const errors = [];
  const catalog = JSON.parse(fs.readFileSync(path.join(root, "catalog/agents.json"), "utf8"));
  const entries = [...(catalog.agents || []), ...(catalog.coordinators || [])];
  const unique = new Map();
  for (const entry of entries) {
    if (unique.has(entry.name)) errors.push(`duplicate catalog role: ${entry.name}`);
    unique.set(entry.name, entry);
  }
  const dirs = ["plugins/agentchef/agents", "templates/codex/agents"];
  const fileSets = dirs.map((dir) => new Set(fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith(dir.includes("plugins") ? ".md" : ".toml")).map((name) => name.slice(0, name.lastIndexOf(".")))));
  const catalogNames = new Set(unique.keys());
  for (const name of catalogNames) {
    const kebab = name.replaceAll("_", "-");
    if (!fileSets[0].has(kebab)) errors.push(`missing Claude role file: ${kebab}.md`);
    if (!fileSets[1].has(name)) errors.push(`missing Codex role file: ${name}.toml`);
  }
  for (const [index, names] of fileSets.entries()) {
    const expected = index === 0 ? new Set([...catalogNames].map((name) => name.replaceAll("_", "-"))) : catalogNames;
    for (const name of names) if (!expected.has(name)) errors.push(`unregistered ${index === 0 ? "Claude" : "Codex"} role file: ${name}`);
  }
  // A Claude description names other roles by their listed name (agentchef:<kebab>).
  const claudeForm = (text) => [...catalogNames].reduce((value, role) => value.replace(new RegExp(`\\b${role}\\b`, "g"), `agentchef:${role.replaceAll("_", "-")}`), text);
  for (const [name, entry] of unique) {
    const tomlPath = path.join(root, "templates/codex/agents", `${name}.toml`);
    const mdPath = path.join(root, "plugins/agentchef/agents", `${name.replaceAll("_", "-")}.md`);
    if (!fs.existsSync(tomlPath) || !fs.existsSync(mdPath)) continue;
    const toml = fs.readFileSync(tomlPath, "utf8");
    const md = fs.readFileSync(mdPath, "utf8");
    const title = entry.title;
    if (!title) errors.push(`${name}: catalog title is required`);
    const frontmatter = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const mdDescription = frontmatter?.[1].match(/^description:\s*"([\s\S]*?)"\s*$/m)?.[1];
    const suffix = mdDescription?.match(/ \(TR: ([^)]+)\)"?$/)?.[1];
    const cleanMdDescription = mdDescription?.replace(new RegExp(`^${title ? title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "(?!)"} - `), "").replace(/ \(TR: [^)]+\)"?$/, "");
    if (get(toml, "name") !== name) errors.push(`${name}: TOML name mismatch`);
    if (get(toml, "description") !== entry.description) errors.push(`${name}: TOML description differs from catalog`);
    for (const key of ["name", "description", "model"]) if (!get(toml, key)) errors.push(`${name}: TOML ${key} is required`);
    if (!/^developer_instructions\s*=\s*"""/m.test(toml)) errors.push(`${name}: TOML developer_instructions is required`);
    if (!/^nickname_candidates\s*=\s*\[/m.test(toml)) errors.push(`${name}: TOML nickname_candidates is required`);
    const candidates = toml.match(/^nickname_candidates\s*=\s*\[([^\]]*)\]/m)?.[1] || "";
    // Codex drops the whole role file on a non-ASCII nickname, so the template holds the folded title.
    if (/[^\x20-\x7e\s]/.test(candidates)) errors.push(`${name}: nickname_candidates must be ASCII or Codex ignores the role`);
    const asciiTitle = foldTurkish(title || "");
    if (!candidates.includes(JSON.stringify(asciiTitle))) errors.push(`${name}: nickname_candidates must include the ASCII catalog title "${asciiTitle}"`);
    // Coordinators are board-only; since 1.11.1 their listed description drops the title prefix.
    const coordinator = name.endsWith("_coordinator");
    if (!mdDescription || (coordinator ? mdDescription.startsWith(`${title} - `) : !mdDescription.startsWith(`${title} - `))) errors.push(`${name}: Claude description must ${coordinator ? "omit" : "start with"} catalog title`);
    if (!suffix || suffix.trim().split(/\s+/).length < 3 || suffix.trim().split(/\s+/).length > 14) errors.push(`${name}: Claude description needs 3-14 Turkish trigger words`);
    if (cleanMdDescription !== claudeForm(entry.description)) errors.push(`${name}: Claude description differs from catalog outside title/TR form`);
  }
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const errors = validateRoleRegistryParity(process.cwd());
  if (errors.length) {
    console.error("Role registry parity validation failed:");
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else console.log(`Role registry parity validation passed (${JSON.parse(fs.readFileSync("catalog/agents.json", "utf8")).agents.length + JSON.parse(fs.readFileSync("catalog/agents.json", "utf8")).coordinators.length} roles).`);
}

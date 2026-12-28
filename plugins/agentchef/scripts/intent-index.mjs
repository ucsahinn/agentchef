#!/usr/bin/env node
// Session-start hook: prints a compact "request -> skill, agent" map built from
// the plugin's rendered routing index, so the model knows from the first turn
// which skill and which specialist fit which request. Names are printed exactly
// as the Skill and Agent tools accept them: plugin entries carry the
// "agentchef:" prefix, the user's own companions are already full names. At most
// 44 lines and 4 KB; one local file read, no network, no state. Fails open: any
// problem prints nothing and exits 0. AGENTCHEF_INTENT_INDEX=off disables it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookEnabled } from "./hook-flags.mjs";

export const MAX_LINES = 44;
export const MAX_BYTES = 4096;
const IDENTIFIER = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const COMPANION = /^(?:[a-z0-9][a-z0-9_.-]{0,31}:)?[a-z0-9][a-z0-9_.-]{0,63}$/;
const PHRASE = /^[a-z0-9][a-z0-9 .-]{0,40}$/;
const HEADER = "AgentChef map, request -> skill | agent. When a request matches a line, load that skill with the Skill tool first; for non-trivial work also use the agent. Skip a name that is not installed:";

const listOf = (value) => (Array.isArray(value) ? value : []);
const first = (value, pattern) => listOf(value).find((id) => typeof id === "string" && pattern.test(id)) || null;

export function buildIntentIndex(index) {
  const lines = [HEADER];
  const profiles = [...listOf(index?.profiles)]
    .sort((a, b) => (b?.match?.priority || 0) - (a?.match?.priority || 0));
  for (const profile of profiles) {
    if (lines.length >= MAX_LINES) break;
    // A profile whose skill loads only on explicit request stays out of the map.
    if (profile?.autoSkillMode === "suggest") continue;
    const phrases = listOf(profile?.match?.phrases)
      .map((entry) => (Array.isArray(entry) ? entry[0] : entry))
      .filter((phrase) => typeof phrase === "string" && PHRASE.test(phrase))
      .slice(0, 2);
    const own = first([profile?.autoSkill], IDENTIFIER);
    const skill = own ? `agentchef:${own}` : first(profile?.companions?.skills, COMPANION);
    const role = first(profile?.agents, IDENTIFIER);
    const agent = first(profile?.companions?.agents, COMPANION) || (role ? `agentchef:${role.replace(/_/g, "-")}` : null);
    const targets = [skill && `skill ${skill}`, agent && `agent ${agent}`].filter(Boolean);
    if (!phrases.length || !targets.length) continue;
    const line = `${phrases.join(", ")} -> ${targets.join(" | ")}`;
    // One long line must not hide every profile after it.
    if (Buffer.byteLength(`${lines.join("\n")}\n${line}\n`, "utf8") > MAX_BYTES) continue;
    lines.push(line);
  }
  return lines.length > 1 ? `${lines.join("\n")}\n` : "";
}

function main() {
  if (String(process.env.AGENTCHEF_INTENT_INDEX || "").toLowerCase() === "off") return;
  if (!hookEnabled("intent-index")) return;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const index = JSON.parse(fs.readFileSync(path.join(here, "routing-index.json"), "utf8"));
  const text = buildIntentIndex(index);
  if (text) process.stdout.write(text);
}

if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]).toLowerCase() === fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase(); } catch { return false; } })()) {
  try { main(); } catch { /* fail open */ }
  process.exitCode = 0;
}

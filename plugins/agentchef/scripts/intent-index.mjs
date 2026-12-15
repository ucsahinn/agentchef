#!/usr/bin/env node
// Session-start hook: prints a compact "intent -> tool" index built from the
// plugin's rendered routing index (intent phrase -> skill / first agent), so
// the model knows which specialist fits which request. At most 30 lines and
// 2 KB; one local file read, no network, no state. Fails open: any problem
// prints nothing and exits 0. Set AGENTCHEF_INTENT_INDEX=off to disable.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookEnabled } from "./hook-flags.mjs";

export const MAX_LINES = 30;
export const MAX_BYTES = 2048;
const IDENTIFIER = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const PHRASE = /^[a-z0-9][a-z0-9 .-]{0,40}$/;

export function buildIntentIndex(index) {
  const lines = ["AgentChef intent -> tool (advisory):"];
  const profiles = [...(Array.isArray(index?.profiles) ? index.profiles : [])]
    .sort((a, b) => (b?.match?.priority || 0) - (a?.match?.priority || 0));
  for (const profile of profiles) {
    if (lines.length >= MAX_LINES) break;
    const phrases = (profile?.match?.phrases || [])
      .map((entry) => (Array.isArray(entry) ? entry[0] : entry))
      .filter((phrase) => typeof phrase === "string" && PHRASE.test(phrase))
      .slice(0, 2);
    const targets = [profile?.autoSkill, ...(Array.isArray(profile?.agents) ? profile.agents.slice(0, 1) : [])]
      .filter((id) => typeof id === "string" && IDENTIFIER.test(id));
    if (!phrases.length || !targets.length) continue;
    const line = `${phrases.join(", ")} -> ${targets.join(", ")}`;
    const next = `${lines.join("\n")}\n${line}`;
    if (Buffer.byteLength(`${next}\n`, "utf8") > MAX_BYTES) break;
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch { /* fail open */ }
  process.exitCode = 0;
}

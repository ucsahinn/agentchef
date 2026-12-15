// One switch for every AgentChef plugin hook (R6).
//   AGENTCHEF_HOOK_PROFILE = minimal | standard (default) | strict
//   AGENTCHEF_HOOKS_DISABLED = comma-separated hook ids
// minimal keeps only the safety guards; standard adds the advisory hooks;
// strict also turns the config-protection prompt into a block. Each hook's
// own off switch (for example AGENTCHEF_ROUTING_HINT=off) still works.
// Pure: reads only the env object it is given.
export const HOOK_IDS = Object.freeze(["agent-spawn-guard", "git-bypass-guard", "config-protection", "verifier-gate", "routing-hint", "intent-index", "skill-usage"]);
const MINIMAL = new Set(["agent-spawn-guard", "git-bypass-guard"]);

export function hookProfile(env = process.env) {
  const value = String(env.AGENTCHEF_HOOK_PROFILE || "").trim().toLowerCase();
  return ["minimal", "standard", "strict"].includes(value) ? value : "standard";
}

export function hookEnabled(id, env = process.env) {
  const disabled = String(env.AGENTCHEF_HOOKS_DISABLED || "").split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  if (disabled.includes(id) || disabled.includes("all")) return false;
  if (hookProfile(env) === "minimal") return MINIMAL.has(id);
  return true;
}

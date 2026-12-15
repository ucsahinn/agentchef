// R16: deterministic observability readiness. Checks that the repo's signal
// sources exist and are reachable through an npm script; sends no telemetry.
export const OBSERVABILITY_SIGNALS = [
  { id: "status", file: "scripts/codex-status.mjs", npmScript: "codex:status" },
  { id: "doctor", file: "scripts/codex-doctor.mjs", npmScript: "codex:doctor" },
  { id: "runtime-verify", file: "scripts/verify-install-runtime.mjs", npmScript: "verify:install:runtime" },
  { id: "token-audit", file: "scripts/analyze-token-surfaces.mjs", npmScript: "token:audit" },
  { id: "skill-sources", file: "scripts/verify-skill-sources.mjs", npmScript: "verify:skills" },
  { id: "operation-journal", file: "scripts/lib/operation-journal.mjs", npmScript: "validate" }
];

export function inspectObservability({ exists, packageScripts = {} }) {
  const failures = [];
  let ready = 0;
  for (const signal of OBSERVABILITY_SIGNALS) {
    const fileOk = exists(signal.file);
    const scriptOk = typeof packageScripts[signal.npmScript] === "string";
    if (!fileOk) failures.push(`Observability signal ${signal.id} is missing its source ${signal.file}`);
    if (!scriptOk) failures.push(`Observability signal ${signal.id} has no npm script ${signal.npmScript}`);
    if (fileOk && scriptOk) ready += 1;
  }
  return { total: OBSERVABILITY_SIGNALS.length, ready, failures };
}

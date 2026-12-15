// R4: harness adapter compliance matrix. A support claim without an install
// path, a verification command, an owner, and a verification date is a failure.
export const ADAPTER_TIERS = ["native", "adapter-backed", "instruction-backed", "reference-only"];
const REQUIRED_STRINGS = ["id", "harness", "surface", "installPath", "verifyCommand", "owner", "last_verified_at"];
export const STALE_AFTER_DAYS = 180;

export function validateAdapterMatrix(matrix, { packageScripts = {}, exists = () => true, now = Date.now() } = {}) {
  const failures = [];
  const warnings = [];
  const tiers = Array.isArray(matrix?.tiers) ? matrix.tiers : [];
  if (JSON.stringify(tiers) !== JSON.stringify(ADAPTER_TIERS)) failures.push(`Harness adapter matrix must declare tiers ${ADAPTER_TIERS.join(", ")}`);
  const seen = new Set();
  for (const [index, entry] of (matrix?.entries ?? []).entries()) {
    const label = entry?.id || `entry #${index + 1}`;
    for (const field of REQUIRED_STRINGS) {
      if (typeof entry?.[field] !== "string" || entry[field].trim() === "") failures.push(`Harness adapter ${label} is missing ${field}`);
    }
    if (!ADAPTER_TIERS.includes(entry?.tier)) failures.push(`Harness adapter ${label} has an unknown tier ${entry?.tier}`);
    if (entry?.id) {
      if (seen.has(entry.id)) failures.push(`Harness adapter ${entry.id} is a duplicate id`);
      seen.add(entry.id);
    }
    const verify = typeof entry?.verifyCommand === "string" ? entry.verifyCommand.trim() : "";
    const npmScript = /^npm run ([\w:.-]+)/.exec(verify)?.[1];
    const nodeScript = /^node (\S+)/.exec(verify)?.[1];
    if (npmScript && typeof packageScripts[npmScript] !== "string") failures.push(`Harness adapter ${label} verifyCommand names an npm script that does not exist: ${npmScript}`);
    if (nodeScript && !exists(nodeScript)) failures.push(`Harness adapter ${label} verifyCommand script does not exist: ${nodeScript}`);
    if (verify && !npmScript && !nodeScript) failures.push(`Harness adapter ${label} verifyCommand must be an "npm run" or "node" command`);
    if (typeof entry?.last_verified_at === "string" && entry.last_verified_at.trim() !== "") {
      const verified = /^\d{4}-\d{2}-\d{2}$/.test(entry.last_verified_at) ? Date.parse(`${entry.last_verified_at}T00:00:00Z`) : NaN;
      if (!Number.isFinite(verified)) failures.push(`Harness adapter ${label} last_verified_at must be YYYY-MM-DD`);
      else if (verified > now) failures.push(`Harness adapter ${label} last_verified_at is in the future`);
      else if (now - verified > STALE_AFTER_DAYS * 86400000) warnings.push(`Harness adapter ${label} was last verified more than ${STALE_AFTER_DAYS} days ago (older than the freshness window)`);
    }
  }
  return { failures, warnings };
}

// R8: "present in config" is not "working". Order is the evidence ladder.
export const LIVE_STATUS_LADDER = ["configured", "authenticated", "verified", "stale", "missing"];
export const DEFAULT_STALE_AFTER_MS = 14 * 24 * 3600 * 1000;

export function liveStatus({ configured = false, authenticated = false, verifiedAt = null, duplicateOf = null, staleAfterMs = DEFAULT_STALE_AFTER_MS } = {}, now = Date.now()) {
  if (!configured) return { state: "missing", verdict: "cut", next: "Not configured; remove the claim or configure it." };
  if (!authenticated) return { state: "configured", verdict: "next-fix", next: "Configured only; authenticate, then verify." };
  const verified = verifiedAt === null || verifiedAt === undefined ? NaN : typeof verifiedAt === "number" ? verifiedAt : Date.parse(verifiedAt);
  if (!Number.isFinite(verified)) return verifiedAt === null || verifiedAt === undefined
    ? { state: "authenticated", verdict: "next-fix", next: "Authenticated but never verified; run its verify command." }
    : { state: "stale", verdict: "next-fix", next: "Verification time is unreadable; re-verify." };
  if (now - verified > staleAfterMs) return { state: "stale", verdict: "next-fix", next: "Verification is older than the freshness window; re-verify." };
  if (duplicateOf) return { state: "verified", verdict: "merge", next: `Overlaps ${duplicateOf}; merge into one.` };
  return { state: "verified", verdict: "keep", next: "Recently verified." };
}

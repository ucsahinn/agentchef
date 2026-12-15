// `npm pack --json` prints an array on npm 11 and an object keyed by package
// name on npm 12; both mean the same list of pack results.
export function normalizePackOutput(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    return Object.values(parsed).filter((value) => value && typeof value === "object" && Array.isArray(value.files));
  }
  return [];
}

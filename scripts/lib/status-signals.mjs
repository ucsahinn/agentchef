// R15: a signal that was not measured is "unknown", never green.
const MEASURED = new Set(["ok", "attention", "fail"]);

export function signalState(signal) {
  if (!signal || typeof signal !== "object") return "unknown";
  if (signal.inspected === false) return "unknown";
  return MEASURED.has(signal.status) ? signal.status : "unknown";
}

export function summarizeSignals(signals) {
  const states = Object.fromEntries(Object.entries(signals).map(([name, signal]) => [name, signalState(signal)]));
  return { states, unknownCount: Object.values(states).filter((state) => state === "unknown").length };
}

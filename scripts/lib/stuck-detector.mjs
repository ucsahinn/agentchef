// H21: detects a worker that is going in circles from the `codex exec --json` event stream.
// Two signals: the same command repeated `repeat` times in a row, and (optional) `noChangeTurns` turns without a file change.
// The caller stops the worker and resumes its thread with nudgePrompt(); the detector fires once until reset().
export function createStuckDetector({ repeat = 4, noChangeTurns = 0 } = {}) {
  let last = null, count = 0, turnsSinceChange = 0, fired = false;
  return {
    observe(event) {
      if (fired) return null;
      const type = event?.type || event?.event, item = event?.item;
      if (type === "item.completed" && item?.type === "command_execution" && typeof item.command === "string") {
        const command = item.command.trim().replace(/\s+/g, " ");
        count = command === last ? count + 1 : 1; last = command;
        if (repeat > 0 && count >= repeat) { fired = true; return { kind: "repeated_command", command: command.slice(0, 200), count }; }
      }
      if (type === "item.completed" && item?.type === "file_change") { turnsSinceChange = 0; last = null; count = 0; }
      if (type === "turn.completed" && noChangeTurns > 0) {
        turnsSinceChange += 1;
        if (turnsSinceChange >= noChangeTurns) { fired = true; return { kind: "no_progress", turns: turnsSinceChange }; }
      }
      return null;
    },
    reset() { last = null; count = 0; turnsSinceChange = 0; fired = false; }
  };
}
export function detectStuck(events, options) {
  const detector = createStuckDetector(options);
  for (const event of events) { const hit = detector.observe(event); if (hit) return hit; }
  return null;
}
export function nudgePrompt(stuck) {
  const what = stuck?.kind === "no_progress"
    ? `${stuck.turns} turns passed without a file change`
    : `the command \`${stuck?.command ?? "?"}\` ran ${stuck?.count ?? "several"} times in a row`;
  return `Stuck check: ${what}. Stop repeating it. Re-read the brief's Done when, pick a different approach or make the change now; if you cannot progress inside your write scope, return the JSON handoff with verdict partial or blocked and say why. Team rules still apply.`;
}

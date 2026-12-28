import fs from "node:fs";
import { fileURLToPath } from "node:url";

// Whether Node was started with this module. Both paths are resolved first: a
// checkout reached through a junction or symlink has two names, and comparing
// them as text made a script exit 0 without doing anything.
export function invokedDirectly(moduleUrl, entry = process.argv[1]) {
  if (!entry) return false;
  try {
    const resolved = [entry, fileURLToPath(moduleUrl)].map((file) => fs.realpathSync(file));
    return process.platform === "win32" ? resolved[0].toLowerCase() === resolved[1].toLowerCase() : resolved[0] === resolved[1];
  } catch {
    return false;
  }
}

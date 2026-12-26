import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const created = [];

process.on("exit", () => {
  for (const dir of created) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // A locked fixture must not turn a passing test file into a failure.
    }
  }
});

// Creates a scratch directory that is removed when the test file exits.
export function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

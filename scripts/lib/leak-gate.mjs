import { spawnSync } from "node:child_process";
import path from "node:path";
import { secretLikeMatch } from "./secret-classifier.mjs";

// G7: open-source leak gate helpers. Output is limited to a category, a file,
// a short commit id, and at most 4 characters of the value.
export function maskSecret(value) {
  const text = String(value ?? "");
  return `${text.length > 4 ? text.slice(0, 4) : ""}***`;
}

// Code-shaped matches (token = something) are the classifier's content-rejection
// heuristics, too noisy for source history; only key-shaped categories count here.
const NOISY_CATEGORIES = new Set(["labeled-secret", "bearer-token"]);
const FIXTURE_MARK = /example|dummy|fake|placeholder|redacted|test-only|your[_-]?(?:token|key|secret)/i;

export function looksSynthetic(value) {
  const text = String(value);
  const credentialUrl = /^[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:([^\s@/]+)@/i.exec(text);
  if (credentialUrl && /^(?:[{<$%*]|pass(?:word)?$|secret$|user$|changeme$|x+$)/i.test(credentialUrl[1])) return true;
  if (FIXTURE_MARK.test(text)) return true;
  if (/abcdefgh|ABCDEFGH|12345678|01234567/.test(text)) return true;
  return new Set(text.slice(4)).size <= 4;
}

export function scanDiffForSecrets(diffText) {
  const findings = [];
  let commit = "";
  let file = "";
  // "+++ " names a file only in a file header (between "diff --git" and the
  // first "@@"); inside a hunk it is an added line that starts with "++ ".
  let inHeader = false;
  for (const line of String(diffText).split(/\r?\n/)) {
    if (line.startsWith("COMMIT:")) { commit = line.slice(7, 19); file = ""; inHeader = false; continue; }
    if (line.startsWith("diff --git ")) { inHeader = true; continue; }
    if (line.startsWith("@@")) { inHeader = false; continue; }
    if (inHeader) { if (line.startsWith("+++ ")) file = line.slice(4).replace(/^b\//, ""); continue; }
    if (!line.startsWith("+")) continue;
    const hit = secretLikeMatch(line.slice(1), { filePath: file });
    if (hit && !NOISY_CATEGORIES.has(hit.category) && !looksSynthetic(hit.match)) findings.push({ commit, file, category: hit.category, sample: maskSecret(hit.match) });
  }
  return findings;
}

export function scanGitHistory(root, { maxBuffer = 512 * 1024 * 1024 } = {}) {
  const result = spawnSync("git", ["log", "--all", "-p", "-U0", "--no-color", "--no-ext-diff", "--format=COMMIT:%H"], {
    cwd: root, encoding: "utf8", maxBuffer, windowsHide: true
  });
  if (result.error || result.status !== 0) {
    return { ok: false, findings: [], reason: result.error ? result.error.code || "git could not run" : "git log failed (not a repository?)" };
  }
  return { ok: true, findings: scanDiffForSecrets(result.stdout) };
}

// Files the working-tree scan cannot read as text are blind spots; the gate
// counts them so a new unreadable file type cannot slip past unnoticed.
export function countUnscannable(files, { isText, allowedBinary }) {
  const unscannable = files.filter((file) => !isText(file) && !allowedBinary.has(path.extname(file).toLowerCase()));
  return { count: unscannable.length, files: unscannable };
}

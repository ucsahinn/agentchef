// G6: native Claude Code binary health. npm >= 12 skips install scripts, so an
// auto-update can leave a ~1 KB placeholder instead of the real native binary.
export const CLAUDE_PACKAGE = "@anthropic-ai/claude-code";
// The real binary is far above 10 MB; the placeholder shim is about 1 KB.
export const MIN_NATIVE_BINARY_BYTES = 1024 * 1024;

export function npmMajor(version) {
  const match = /^v?(\d+)\./.exec(String(version ?? "").trim());
  return match ? Number(match[1]) : null;
}

export function allowScriptsCovers(value, packageName = CLAUDE_PACKAGE) {
  if (typeof value !== "string" || value.trim() === "") return false;
  let entries;
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    try { entries = JSON.parse(trimmed); } catch { entries = []; }
  } else {
    entries = trimmed.split(/[,\s]+/);
  }
  return entries.some((entry) => typeof entry === "string" && entry.trim().replace(/^["']|["']$/g, "") === packageName);
}

export function inspectClaudeNative({ binarySize = null, npmVersion = null, allowScripts = undefined } = {}) {
  const failures = [];
  let binary;
  if (binarySize === null || binarySize === undefined) {
    binary = { status: "missing" };
  } else if (binarySize < MIN_NATIVE_BINARY_BYTES) {
    binary = { status: "fail", size: binarySize };
    failures.push(`Claude Code native binary is only ${binarySize} bytes, a placeholder; re-run the package install.cjs and allow its install script (npm config allow-scripts).`);
  } else {
    binary = { status: "ok", size: binarySize };
  }
  const major = npmMajor(npmVersion);
  let allow;
  if (major === null) allow = { status: "unknown" };
  // Without a binary under the npm root there is no npm install to break.
  else if (major < 12 || binary.status === "missing") allow = { status: "not-required" };
  else if (allowScriptsCovers(allowScripts)) allow = { status: "ok" };
  else {
    allow = { status: "fail" };
    failures.push(`npm ${npmVersion} skips install scripts and allow-scripts does not cover ${CLAUDE_PACKAGE}; the next auto-update can leave a placeholder binary.`);
  }
  return { binary, allowScripts: allow, failures };
}

const LABEL = String.raw`(?<![A-Za-z0-9])(?:(?:pg)?password|passwd|parola|[sş][iıİ]fre|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|connection[_-]?string|token|secret|secret[_-]?access[_-]?key|account[_-]?key)["']?\s*[:=]\s*`;
// A value that only names where the secret lives is not one: an environment
// lookup with nothing after it, or a member expression in code. A fallback
// literal behind the lookup is still checked.
const REFERENCE = String.raw`(?:["'\x60]?(?:(?:process|import\.meta)\.env(?:\.\w+|\[["']\w+["']\])|os\.environ(?:\[["']\w+["']\]|\.get\(["']\w+["']\))|os\.getenv\(["']\w+["']\)|\$env:\w+|\$\{\w+\}|\$\{\{[^}\n]*\}\})["'\x60]?[ \t]*(?:[,;)}\r\n]|$)|[a-z]+(?:\.[a-z_]+)+[ \t]*[,;)]|(?:this|self|response|res|result|data|body|page|request|req|config|settings|options|args)(?:\.[a-z_]+)+[ \t]*(?:[\r\n]|$))`;
const SECRET_PATTERNS = [
  ["private-key", /-----BEGIN(?: [A-Z0-9]+)? PRIVATE KEY(?: BLOCK)?-----/i],
  ["openai-key", /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ["stripe-key", /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/],
  ["npm-token", /\bnpm_[A-Za-z0-9]{30,}\b/],
  ["gitlab-token", /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ["slack-token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["aws-access-key", /\bAKIA[0-9A-Z]{16}\b/],
  ["bearer-token", /\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*/i],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  // The scheme is bounded: unbounded, a long "a.a.a." run takes quadratic time.
  ["url-credentials", /[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:@/]+:[^\s@/]+@/i],
  // Last, so a key-shaped value is reported as the key it is. A quote may close
  // the name (JSON) and an underscore may precede it (DB_PASSWORD).
  ["labeled-secret", new RegExp(String.raw`${LABEL}(?!${REFERENCE})[^\s]{12,}`, "i")]
];

// Test and fixture files legitimately carry credential-shaped values. For those paths only the weak "labeled-secret"
// pattern is context-sensitive: a value that is plainly a placeholder (marked test-only/example/dummy/fake, read from
// the environment, built at runtime, or a repeated character) is not a secret. Key-shaped tokens (private keys, sk-,
// ghp_, AKIA, JWTs, ...) are rejected in every file, so a real secret pasted into a test still fails.
const TEST_PATH = /(?:^|\/)(?:tests?|__tests__|__mocks__|specs?|fixtures?|testdata|e2e)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|_test\.(?:py|go|rs)$|(?:^|\/)[^/]*tests?\.(?:gd|cs|ps1)$/i;
const PLACEHOLDER_MARK = /test-only|example|dummy|fake|placeholder|changeme|not-a-real|redacted|your[_-]?(?:token|key|secret|password)/i;
export function isTestPath(filePath) {
  return typeof filePath === "string" && TEST_PATH.test(filePath.replaceAll("\\", "/"));
}
function labeledValue(text) {
  const match = new RegExp(String.raw`${LABEL}([^\s]{12,})`, "i").exec(text);
  return match ? match[1] : null;
}
function isPlaceholderValue(value) {
  const bare = value.replace(/^["'`]+|["'`,;)]+$/g, "");
  if (PLACEHOLDER_MARK.test(bare)) return true;
  if (/process\.env|os\.environ|getenv|\$\{|\.repeat\(|\bjoin\(|^\$[A-Za-z_]/.test(value)) return true;
  return new Set(bare).size <= 3;
}

export function secretLikeCategory(value, { filePath } = {}) {
  const text = typeof value === "string" ? value : "";
  const category = SECRET_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
  if (category === "labeled-secret" && isTestPath(filePath)) {
    const labeled = labeledValue(text);
    if (labeled && isPlaceholderValue(labeled)) {
      return SECRET_PATTERNS.filter(([name]) => name !== "labeled-secret").find(([, pattern]) => pattern.test(text))?.[0] ?? null;
    }
  }
  return category;
}

export function assertNoSecretLikeContent(value) {
  const category = secretLikeCategory(value);
  if (category) throw new Error(`Content contains a ${category} and was rejected.`);
}

// Same decision as secretLikeCategory plus the matched text, for callers that
// must show at most a masked prefix (the leak gate). Never print `match` whole.
export function secretLikeMatch(value, { filePath } = {}) {
  const category = secretLikeCategory(value, { filePath });
  if (!category) return null;
  const pattern = SECRET_PATTERNS.find(([name]) => name === category)[1];
  const match = pattern.exec(typeof value === "string" ? value : "");
  return { category, match: match ? match[0] : "" };
}

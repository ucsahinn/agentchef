// Claude Code deny rules for credential stores and local env files (G4).
// Read and Edit rules use gitignore-style paths: `~/` is the home directory,
// `**/` matches below the opened folder and `//**/` on every drive. Only exact env file names are listed, so
// templates such as `.env.example` stay readable; deny always wins over allow.
// Shell reads (`cat ~/.ssh/id_rsa`) are not covered by these rules; the Beyin
// pre-tool-use guard handles those.
const SENSITIVE_PATHS = Object.freeze([
  "~/.ssh/**", "~/.aws/**", "~/.azure/**", "~/.gnupg/**", "~/.kube/**", "~/.config/gcloud/**",
  "~/.docker/config.json", "~/.netrc", "~/.npmrc", "~/.pypirc", "~/.git-credentials",
  "~/.config/gh/hosts.yml", "~/.codex/auth.json", "~/.codex/.credentials.json", "~/.claude/.credentials.json",
  ...["**/", "//**/"].flatMap((anywhere) => [
    ".env", ".env.local", ".env.development.local", ".env.test.local", ".env.production", ".env.production.local",
    "*.pem", "*.key", "id_rsa", "id_ed25519"
  ].map((name) => `${anywhere}${name}`))
]);

export function sensitivePathDenyRules() {
  return ["Read", "Edit"].flatMap((tool) => SENSITIVE_PATHS.map((entry) => `${tool}(${entry})`));
}

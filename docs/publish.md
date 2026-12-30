# Publishing Checklist

Publishing is the point where local confidence becomes a public claim. Keep it deliberate: verify first, review the exact diff, and only then create commits, tags, or releases with explicit approval.

Release candidate baseline: **v1.3.5**.

Development version **v1.14.10** tightens the guards, frees and stops team workers properly, and ignores link text when it suggests a route; v1.14.9 fixed what a full read of the code found in team runs, the installer, and the guards; v1.14.8 kept your own Codex settings on update and let interrupted team workers resume on current Codex; v1.14.7 removed a permission rule Claude Code warned about and counted files changed by helpers in the verifier gate; v1.14.6 made the Codex git guard block on Windows and closed permission and team-run gaps; v1.14.5 started Codex helpers without a copy of the parent history; v1.14.4 stopped two everyday phrasings from triggering unrelated suggestions; v1.14.3 routed game balance, 3D asset and video editing requests to their own specialists; v1.14.2 loaded every Codex agent and unblocked Windows team workers; v1.14.1 named your own specialist agents in Codex too; v1.14.0 routed everyday requests to the right skill and agent and added hook guards; v1.13.1 hardened script entry points, spawn environments and the verifier gate; v1.13.0 gave each team-run worker a model tier, records pilot metrics, adds a verifier gate and makes four sensitive skills explicit-only, on top of the 1.12.0 domain roles and budgets.

## Before Commit Or Push

```bash
npm run check
npm run validate:release
npm run verify:skills:online
node scripts/plan-install.mjs --all --json --redact-paths
npm run validate:install-state
npm run release:notes:check
git status --short
git diff --check
git diff --cached --check
```

`npm run check` can run during development with a dirty worktree. The separate
`validate:release` gate is intentionally strict: the index and worktree must be
clean, and the package version must not already have a local tag.

If Gitleaks is available:

```bash
gitleaks detect --redact --no-banner --no-git --verbose
```

Review the staged diff file by file. Do not stage ignored `.serena/`, `tmp/`, logs, caches, screenshots, archives, package tarballs, auth state, sessions, or memories.

## Prepare Release Notes

`docs/release-notes.md` describes the release users should install now. `CHANGELOG.md` keeps the complete history. Generate the GitHub Release body from only the current section:

```bash
npm run release:notes
```

The generated file is `tmp/release-notes-current.md`; it is local release input, not tracked source.

## Publish An Existing Repository

After explicit approval and a clean staged review:

```bash
git commit -m "Prepare AgentChef public docs"
git push origin main
```

For a future version, replace `<version>` only after package metadata and both release-note files are aligned:

```bash
git tag -a v<version> -m "AgentChef v<version>"
git push origin v<version>
gh release create v<version> --title "AgentChef v<version>" --notes-file tmp/release-notes-current.md
```

## Verify The Public State

```bash
git rev-parse HEAD
git -c http.sslBackend=openssl ls-remote origin refs/heads/main
gh run list --workflow validate --branch main --limit 1
gh release view v<version>
```

The local and remote commits must match, CI must be green, and the release tag must resolve to the intended commit.

## Never Publish

- credentials, auth files, cookies, private keys, or signing material
- Codex sessions, memories, logs, browser profiles, or local databases
- machine-specific paths or project trust state
- generated installers, archives, build output, dependency folders, or scratch reports as regular source files

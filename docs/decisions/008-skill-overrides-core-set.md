# ADR-008: Recommended `skillOverrides` "on" set for automatic skill selection

## Status

Proposed (recommendation only; AgentChef does not write user settings)

## Date

2026-12-09

## Context

Claude Code lists a skill with its description only when its `skillOverrides`
value is `on` or absent; `name-only` lists the bare name, which the model rarely
matches to a request. A measured setup had 243 skills on `name-only`, including
the everyday workflows, and loaded a skill on 18 of about 1,742 prompts. The
1.11.1 routing hint now names a skill directly ("Skill aracıyla X yükle"), but
the model still needs a description to pick a skill when no profile matches.

Plugin skills (`agentchef:*`, `anthropic-skills:*`) are not affected by
`skillOverrides`; this set covers user skills only.

## Decision

Recommend 20 core workflow skills as `"on"` in `~/.claude/settings.json`
`skillOverrides`, each with a short description (150-250 characters: use case
first, then Turkish and English trigger words). Every other user skill stays
`name-only`, so nothing is removed and the listing grows by roughly 1k tokens.

| Skill | Suggested description |
|---|---|
| verification-before-completion | Before reporting work done, run the checks that prove it. TR: bitti mi, doğrula, kontrol et. EN: verify, done, prove it works. |
| writing-plans | Write an implementation plan for a multi-step change before coding. TR: plan yaz, adım adım. EN: plan, implementation plan. |
| git-hygiene | Clean branches, staging, and commit shape before a commit or PR. TR: git temizliği, commit hazırla. EN: git hygiene, tidy commits. |
| requesting-code-review | Prepare a change for review and ask for one. TR: kod incelemesi iste. EN: request review, ready for review. |
| receiving-code-review | Work through review comments one by one. TR: inceleme yorumlarını uygula. EN: address review feedback. |
| new-feature | Build a new feature end to end with tests. TR: yeni özellik ekle. EN: new feature, add capability. |
| open-pr | Open a pull request with a summary and checks. TR: PR aç. EN: open pull request. |
| release-verify | Check a release candidate before tagging or publishing. TR: sürüm kontrol, yayın öncesi. EN: release check. |
| performance-audit | Measure and fix load time, bundle size, or runtime cost. TR: performans, hız, yavaş. EN: performance, slow, speed. |
| problem-diagnosis | Narrow down an unclear failure before fixing it. TR: sorun ne, neden çalışmıyor. EN: diagnose, why is it failing. |
| beyin-doktor | Diagnose and repair Beyin memory, vault, and hooks. TR: beyin, hafıza, vault bozuk. EN: Beyin health, memory broken. |
| game-development | Godot and general game-dev workflow. TR: oyun, Godot, GDScript, sahne. EN: game, Godot, scene, gameplay. |
| reverse-engineer-anything | Reverse engineer binaries, apps, and bundles with REA/ReVa. TR: tersine mühendislik, decompile. EN: reverse engineer, decompile. |
| yt-turkce-kurgu | Re-edit a video into Turkish with frame checks. TR: Türkçe kurgu, dublaj, altyazı. EN: Turkish re-edit, dub. |
| yt-plan | Plan a YouTube video: idea, angle, structure. TR: video fikri, YouTube planı. EN: YouTube plan, video idea. |
| yt-seo | Titles, descriptions, tags, and chapters for YouTube. TR: başlık, etiket, YouTube SEO. EN: YouTube SEO, title. |
| ffmpeg-skill | Cut, convert, encode, and render media with ffmpeg. TR: video kes, dönüştür, render. EN: ffmpeg, convert, encode. |
| exa-search | Web search for current sources with Exa. TR: internette ara, güncel kaynak. EN: web search, find sources. |
| design-taste-frontend | Raise the visual quality of a UI before shipping it. TR: tasarım kalitesi, arayüz güzelleştir. EN: UI polish, design taste. |
| web-design-guidelines | Review a web UI against layout and accessibility guidelines. TR: web tasarım kuralları. EN: web design review. |

## Consequences

- About 20 x 200 characters (roughly 1k tokens) more in the skill listing, in
  exchange for descriptions on the skills users ask for most.
- Effect to measure after applying: hint-to-load rate and skill calls per 100
  prompts from transcripts, before and after.
- The parent session applies the setting; AgentChef installers do not write
  `skillOverrides`.

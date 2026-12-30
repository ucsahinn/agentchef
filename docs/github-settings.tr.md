# GitHub Repo Ayarları

Bu ayarlar projenin public ilk izlenimini belirler. Yalnız source tree doğrulandıktan ve account-level değişiklik açıkça onaylandıktan sonra manuel uygula.

Yayın adayı temel sürümü: **v1.3.5**.

Geliştirme sürümü **v1.14.10** korumaları sıkılaştırır, takım işçilerini doğru durdurup yazma alanlarını serbest bırakır ve yönlendirme önerirken bağlantı metnine bakmaz; v1.14.9 kodun baştan sona okunmasında takım koşularında, kurulumda ve korumalarda bulunan hataları düzeltti; v1.14.8 güncellemede kendi Codex ayarlarınızı korudu ve yarım kalan takım işçilerini güncel Codex'te sürdürdü; v1.14.7 Claude Code'un uyardığı bir izin kuralını kaldırır ve doğrulayıcı kapısında yardımcıların değiştirdiği dosyaları da sayar; v1.14.6 Codex git korumasının Windows'ta gerçekten engellemesini sağlar, izin ve takım koşusu açıklarını kapatır; v1.14.5 Codex yardımcılarını konuşma geçmişinin kopyası olmadan başlatır; v1.14.4 iki gündelik ifadenin ilgisiz öneri tetiklemesini önledi; v1.14.3 oyun dengesi, 3D varlık ve video kurgu isteklerini kendi uzmanlarına yönlendirdi; v1.14.2 Codex ajanlarının tümünü yükledi ve Windows takım işçilerinin önünü açtı; v1.14.1 kendi uzman ajanlarınızı Codex'te de önerdi; v1.14.0 gündelik istekleri doğru skill ve ajana yönlendirdi ve hook korumaları ekledi; v1.13.1 betik giriş noktalarını, başlatma ortamlarını ve doğrulayıcı kapısını sağlamlaştırdı; v1.13.0, 1.12.0 alan rolleri ve bütçelerinin üzerine her takım koşusu işçisine model kademesi verir, pilot metriklerini kaydeder, doğrulayıcı kapısı ekler ve dört hassas skill'i yalnız açık çağrıya alır.

2026-07-29 tarihli onaylı hesap yazmalarından sonraki canlı read-back: secret
scanning, push protection, vulnerability alerts, Dependabot security updates ve
private vulnerability reporting açık; Wiki kapalı; topic seti aşağıdaki listeyle
eşleşiyor; `main` dört validation check'ini zorunlu tutarken force-push ve branch
silme kapalı. Onaylı maintainer push'ları mümkün kılmak için repo yöneticileri
kuraldan muaf. Custom social preview tek bekleyen hedeftir: GitHub upload'u
authenticated web session üzerinden sunuyor, mevcut isolated browser session'ı
anonim ve public GraphQL alanı hâlâ GitHub'ın ürettiği görseli döndürüyor.

## Repo Yeniden Adlandırma

Depo `gh repo rename agentchef` ile `codex-chef` adından `agentchef` adına
taşındı. GitHub eski adresi yönlendirir; yıldızlar, fork'lar, issue'lar,
release'ler ve tag'ler korunur. Yeniden adlandırmadan sonra her yerel klon
`git remote set-url origin https://github.com/ucsahinn/agentchef.git`
çalıştırmalı ve aşağıdaki dal koruması check adları yeniden uygulanmalıdır,
çünkü portability job adları Node tabanıyla birlikte değişti.

## Açıklama

```text
An unofficial, cross-platform setup kit for OpenAI Codex CLI and Anthropic Claude Code: specialist agents, curated skills, safe MCP defaults, preview-first installation, and clear verification.
```

## Topic’ler

```text
agentchef
codex
codex-cli
claude-code
openai
anthropic
ai-agents
agent-tooling
mcp
model-context-protocol
agent-skills
windows
macos
linux
powershell
developer-tools
security
setup
```

## Website Ve Social Preview

Stabil bir public proje sayfası yoksa website alanını boş bırak. Lokal path, geçici preview URL veya private workspace linki kullanma.

GitHub social preview için `assets/social-preview.png` kullan. Düzenlenebilir
kaynak olarak `assets/social-preview.svg` kalsın. PNG lokal olarak hazırlandı ve
doğrulandı fakat account-level ayara henüz yüklenmedi.

## Repo Özellikleri

- Issues: açık kalsın.
- Vulnerability alerts ve Dependabot security updates: açık.
- Private vulnerability reporting: açık; böylece `SECURITY.md` içindeki özel
  bildirim yolu doğrudan kullanılabilir.
- Discussions: maintainer’lar community sorularını gerçekten yanıtlayacaksa aç.
- Wiki: bu repodaki version-controlled docs kanonik olduğu sürece kapalı.
- Projects: opsiyonel.
- Packages ve sponsorships: aktif bakım yapılmayacaksa kapalı.

## Branch Ve Actions

- Default branch: `main`.
- `main` protection; `validate`, `windows-installer`,
  `portability (ubuntu-latest, Node 22)`, `claude-target` ve
  `portability (macos-latest, Node 24)` check'lerini strict branch freshness ile
  zorunlu tutuyor.
- Force-push ve branch silme kapalı; açıkça onaylanmış maintainer push'ı mümkün
  kalsın diye repo yöneticileri kuraldan muaf.
- Workflow permission’ları read-only, action referansları full commit SHA ile pinned kalmalı.
- Release yayını manuel kalmalı; validation workflow push, tag veya publish yapmamalı.

## Release Metadata

Bir sonraki release için (`<version>` değerini değiştir):

```text
Title: AgentChef v<version>
Tag: v<version>
Notes: tmp/release-notes-current.md
```

Gelecekteki bir release öncesinde `npm run check`, `npm run verify:skills:online`, `npm run release:notes`, `gitleaks detect --redact --no-banner --no-git --verbose` ve [Yayın kontrol listesinde](publish.tr.md) anlatılan lokal/remote commit eşitliği kontrolünü çalıştır.

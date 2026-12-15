# AgentChef Skill'leri

[English](skills.md) | [Türkçe](skills.tr.md)

Skill, Codex workflow'undaki **nasıl** sorusunun cevabıdır. Belirli bir işi her
seferinde sıfırdan tarif etmek yerine odaklı talimatları, referansları ve
gerekirse script'leri tek bir workflow altında toplar.

Codex progressive disclosure kullanır: önce skill'in adını ve kısa açıklamasını
görür, tam `SKILL.md` içeriğini yalnızca görev eşleştiğinde veya skill'i sen
açıkça çağırdığında okur. Bu yüzden katalog; repo ile gelenleri, full install
profilinin ekleyebildiklerini ve yalnızca opsiyonel referans olarak tutulanları
ayrı gösterir.

Resmi Codex kaynağı: [Skill oluşturma](https://developers.openai.com/codex/skills)

## 🍱 Repo İle Gelen Otuz Bir Workflow

Bu skill'ler `agentchef` plugin'inin içindedir ve repo ile birlikte gelir.
Installer onları `AGENTS_HOME/plugins/sources/agentchef/skills/<ad>` plugin
kaynağına yerleştirir; 1.3.0'dan beri `AGENTS_HOME/skills` altına kopyalamaz,
böylece her skill CLI başına bir kez listelenir. Örneğin `$fetch`, `$seo` ve
`$evidence-research` workflow'ları Codex'te `$agentchef:fetch <url>`,
`$agentchef:seo <hedef>` ve `$agentchef:evidence-research <soru>`, Claude
Code'da `/agentchef:<skill>` diye çağrılır. Fetch yalnız explicit çağrıyla çalışır; SEO ile Evidence
Research ise istek açıklamalarıyla açıkça eşleştiğinde otomatik de seçilebilir.

Kişisel marketplace kaydı plugin'i yalnızca keşfedilebilir yapar; kurmaz veya
etkinleştirmez. `$agentchef:fetch` gibi namespace'li çağrılar için
`agentchef@agentchef` plugin'ini `/plugins` ya da `codex plugin add`
ile kurup yeni bir Codex oturumu başlatmak gerekir.

| Skill | Ne için kullanılır? |
| --- | --- |
| [`agentchef-operator`](../plugins/agentchef/skills/agentchef-operator/SKILL.md) | Installer veya güvenlik sınırlarını gevşetmeden bu starter'ı bakımlı tutmak için. |
| [`context-budget-planner`](../plugins/agentchef/skills/context-budget-planner/SKILL.md) | Geniş işlerde kaynak, token kullanımı, compaction handoff ve doğrulama planlamak için. |
| [`adaptive-agent-routing`](../plugins/agentchef/skills/adaptive-agent-routing/SKILL.md) | En dar agent, skill, MCP ve bekleme politikasını seçmek için. 1.3.4 ile yalnızca dört katalog koşulundan biri geçerliyse agent başlatır, eşleşen profilin auto-skill'ini önce yükler ve `autoVerify` profillerinde verifier'ı zorunlu kılar. |
| [`agent-brief`](../plugins/agentchef/skills/agent-brief/SKILL.md) | Orkestratörün başka bir ajana verdiği yedi alanlı brief'i (`coordination-board brief-check` ile denetlenir) ve geri dönen altı alanlı handoff'u (1.3.3 ile `coordination-board handoff-check` ile denetlenir) yazmak için; ekip protokolünü de tutar: Direct ve Team rotaları, görev başına canlı kapasite önerisine göre worker sayısı (koordinatör sayılmaz), birleştirme ve doğrulayan kuralları. |
| [`external-review-workflow`](../plugins/agentchef/skills/external-review-workflow/SKILL.md) | Hiçbir şeyi otomatik yüklemeden secret-safe ve hash-pinned manuel review handoff'u hazırlamak için. |
| [`gptpro`](../plugins/agentchef/skills/gptpro/SKILL.md) | Taze external-review snapshot'ını yükleme yapmadan architecture-aware GPT Pro Project metin bağlamına dönüştürmek için. |
| [`gptpro-handoff`](../plugins/agentchef/skills/gptpro-handoff/SKILL.md) | Review-ID-bound GPT Pro prompt'u yazmak ve dönen raporu implementation öncesinde doğrulamak için. |
| [`fetch`](../plugins/agentchef/skills/fetch/SKILL.md) | Yetkili bir referans siteyi gerçek browser kanıtıyla yeniden kurmak, responsive etkileşimleri doğrulamak ve credential ya da server içi mantık kopyalamadan bütün fidelity farklarını raporlamak için. |
| [`seo`](../plugins/agentchef/skills/seo/SKILL.md) | Ranking veya indexing kanıtı uydurmadan teknik SEO, rendering, structured data, content intent, uluslararası/lokal SEO, performans ve ölçüm işlerini audit etmek, uygulamak ve doğrulamak için. |
| [`evidence-research`](../plugins/agentchef/skills/evidence-research/SKILL.md) | Karar sorusunu çerçevelemek, güncel kaynakları arayıp değerlendirmek, claim'leri izlenebilir tutmak, görüş ayrılıklarını ve belirsizliği açıklamak, yeniden üretilebilir araştırma paketi hazırlamak için. |
| [`offline-diagram-triplet`](../plugins/agentchef/skills/offline-diagram-triplet/SKILL.md) | Mermaid kaynağını network kullanmadan editable Excalidraw, SVG, PNG ve Markdown asset'lerine çevirmek için. |
| [`godot-patterns`](../plugins/agentchef/skills/godot-patterns/SKILL.md) | Yalnızca açıkça çağrılır: Godot 4 GDScript desenleri ve test kurulumu. GDScript, sahne, sinyal ya da .tres kaynağı yazarken, incelerken veya test ederken; ya da hata serbest bırakılmış düğüm, paylaşılan kaynak veya tipsiz koda benziyorsa kullan. |
| [`cross-model-review-loop`](../plugins/agentchef/skills/cross-model-review-loop/SKILL.md) | Yalnızca açıkça çağrılır: İkinci bir modelin bir modelin diff'ini salt okunur incelediği ve her bulgunun düzeltmeden önce doğrulandığı sınırlı çapraz model inceleme döngüsü. Diff'in bağımsız bir inceleyiciye ihtiyacı varsa ve kullanıcı kodun gönderilmesini onayladıysa kullan. |
| [`loop-design-check`](../plugins/agentchef/skills/loop-design-check/SKILL.md) | Yalnızca açıkça çağrılır: Otomatik bir ajan döngüsünü (yeniden deneme, iyileştirme, gecelik ya da kendini onarma) makinece kontrol edilebilir hedef, bağımsız hakem, sert sınırlar ve insanın son anahtarı açısından tasarla veya incele. Döngü kurmadan önce ya da mevcut döngü kontrolden çıkınca veya takılınca kullan. |
| [`council`](../plugins/agentchef/skills/council/SKILL.md) | Yalnızca açıkça çağrılır: Bir kararı üç bağımsız ses, en güçlü itiraz ve sağlayıcı dürüstlüğü etiketiyle değerlendir. Yalnızca kullanıcı belirsiz, pahalı ya da tartışmalı bir karar için konsey isterse kullan; sıradan sorular için değil. |
| [`reverse-engineering-safe`](../plugins/agentchef/skills/reverse-engineering-safe/SKILL.md) | Yalnızca açıkça çağrılır: Binary, Electron uygulaması ve dosya biçimlerinin izole bir kopya üzerinde, kanıt etiketli hafif tersine mühendisliği. Kullanıcı artefaktın sahibiyse ya da analiz yetkisi varsa ve onu çalıştırmadan ne yaptığını öğrenmek istiyorsa kullan. |
| [`web-perimeter-owasp`](../plugins/agentchef/skills/web-perimeter-owasp/SKILL.md) | Yalnızca açıkça çağrılır: Kullanıcının sahip olduğu bir web hedefi için açık dosyalar, CORS, cache, başlıklar ve giriş yüzeyini Node örnekleriyle kapsayan, ağırlıkla salt okunur çevre denetimi. Kullanıcı hedefi adlandırıp yetkiyi onaylarsa kullan. |
| [`content-engine`](../plugins/agentchef/skills/content-engine/SKILL.md) | Yalnızca açıkça çağrılır: Tek bir kaynağı yasaklı kalıp kontrolleri, ses örnekleri ve Türkçe üslup kurallarıyla atomik iddialara ve kanala özel gönderilere çevir. Kaynaktan sosyal medya, bülten ya da blog içeriği hazırlarken veya kazınmış metin güvenli işlenmeliyse kullan. |
| [`benchmark-optimization-loop`](../plugins/agentchef/skills/benchmark-optimization-loop/SKILL.md) | Yalnızca açıkça çağrılır: Ölçülebilir bir değeri dondurulmuş metrik ve değerlendirici, varyant başına tek hipotez ve gürültü seviyesinde duran bir defterle iyileştir. Performans, maliyet ya da kaliteyi tahminle değil benchmark'a karşı ayarlarken kullan. |
| [`database-migrations`](../plugins/agentchef/skills/database-migrations/SKILL.md) | Yalnızca açıkça çağrılır: Expand-contract, eşzamanlı indeks, Prisma create-only ve Postgres performans kontrolleriyle güvenli şema ve veri migration desenleri. Migration yazarken, incelerken, sıralarken ya da yavaş Postgres sorgularını düzeltirken kullan. |
| [`fastapi-patterns`](../plugins/agentchef/skills/fastapi-patterns/SKILL.md) | Yalnızca açıkça çağrılır: Pydantic v2 modelleri, Annotated bağımlılıkları, kimlik doğrulama durum kodları, async testler ve sık tuzaklar için FastAPI desenleri. FastAPI uç noktası, kimlik doğrulama ya da test yazarken veya eski FastAPI kodunu yükseltirken kullan. |
| [`react-next-patterns`](../plugins/agentchef/skills/react-next-patterns/SKILL.md) | Yalnızca açıkça çağrılır: Performans öncelikleri, state konumu, test kurulumu, istemci-sunucu güvenliği ve Next 16 proxy adlandırmasını kapsayan React ve Next.js inceleme paketi. React ya da Next.js bileşeni, veri çekme veya test yazarken ya da incelerken kullan. |
| [`vite-patterns`](../plugins/agentchef/skills/vite-patterns/SKILL.md) | Yalnızca açıkça çağrılır: loadEnv sızıntısı, env önekleri, tip denetimi, deploy sonrası bayat chunk ve barrel dosyalarını kapsayan Vite yapılandırma ve build tuzakları. vite.config, env yönetimi ya da Vite build ve deploy sorunlarında kullan. |
| [`contract-first`](../plugins/agentchef/skills/contract-first/SKILL.md) | Yalnızca açıkça çağrılır: OpenAPI ya da JSON Schema dosyasının tek kaynak olduğu, kodun onu izlediği sözleşme öncelikli API ve şema akışı. Birden fazla tüketicinin bağlı olduğu bir API, olay ya da paylaşılan veri şekli eklerken veya değiştirirken kullan. |
| [`inherit-legacy-style`](../plugins/agentchef/skills/inherit-legacy-style/SKILL.md) | Yalnızca açıkça çağrılır: Eski bir kod tabanının gerçek stilini dört boyutta tara ve düzenlemeden önce kuralları yaz. Tanımadığın ya da dağınık bir repoyu değiştirmek üzereyken ve yeni kod mevcut geleneğe uymalıysa kullan. |
| [`frontend-slides-ui-demo`](../plugins/agentchef/skills/frontend-slides-ui-demo/SKILL.md) | Yalnızca açıkça çağrılır: Her ekrana sığan HTML slayt destesi ve kayıttan önce prova eden betikli Playwright arayüz demoları hazırla. Kullanıcı sunum sayfası ya da kayıtlı ürün tanıtımı isterse kullan. |
| [`santa-method`](../plugins/agentchef/skills/santa-method/SKILL.md) | Yalnızca açıkça çağrılır: İki bağımsız inceleyicinin aynı rubriği uyguladığı ve içerik ya da kod yayımlanmadan önce ikisinin de onay vermesi gereken kapı. Tek inceleme turunun yetmediği yüksek riskli çıktılardan önce kullan. |
| [`motion-foundations`](../plugins/agentchef/skills/motion-foundations/SKILL.md) | Yalnızca açıkça çağrılır: Arayüz animasyonu için hareket token'ları, yay ön ayarları, stagger zamanlaması, reduced-motion desteği ve SSR hidrasyon korumaları. Web arayüzüne animasyon eklerken ya da incelerken kullan. |
| [`prp-prd`](../plugins/agentchef/skills/prp-prd/SKILL.md) | Yalnızca açıkça çağrılır: Kapılı soru aşamaları, hipotez, MoSCoW kapsamı ve aşamalı planla önce problemi ele alan ürün gereksinimleri. Kullanıcı hâlâ belirsiz bir özellik için PRD ya da uygulama planı isterse kullan. |
| [`competitive-analysis`](../plugins/agentchef/skills/competitive-analysis/SKILL.md) | Yalnızca açıkça çağrılır: Taksonomi, ağırlıklı boyutlar ve önce kararı veren raporlamayla rakip araştırması. Kullanıcı bir ürünün alternatiflerle nasıl karşılaştırıldığını ya da hangi pazar boşluğunun hedefleneceğini sorarsa kullan. |

| [`team-conductor`](../plugins/agentchef/skills/team-conductor/SKILL.md) | Kullanıcı kapılarıyla deneysel Claude-Codex takım koşusunu planlama, entegrasyon, doğrulama ve merge adımlarından geçirerek yönetmek için. |

## ✅ Full Install İçin İncelenmiş On Sekiz Skill

Bu kayıtlar katalogda `install: true` taşır. Full install profili için
uygundurlar; package/skill çifti katalogda sabitlenir ve online doğrulama bu
çiftin hâlâ çözüldüğünü kontrol eder. Installer her birini bundled skill'lerle
aynı plugin kaynağına, `.agentchef-source.json` provenance kaydıyla yazar;
böylece bunlar da plugin altında görünür.

| Skill | Ne ekler? | Kaynak | Lisans |
| --- | --- | --- | --- |
| `dependency-upgrade` | Uyumluluk kontrolüyle adımlı dependency upgrade. | [wshobson/agents](https://github.com/wshobson/agents) | MIT |
| `gh-fix-ci` | Failing GitHub Actions kontrolleri için resmi OpenAI workflow'u. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `git-workflow-and-versioning` | Atomik commit, temiz branch ve pull request, semantic version, tag ve changelog. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `shipping-and-launch` | Yayın öncesi checklist, monitoring, kademeli rollout ve rollback planı. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `systematic-debugging` | Kod değişmeden önce root-cause araştırması. | [obra/superpowers](https://github.com/obra/superpowers) | MIT |
| `improve-codebase-architecture` | Mimariyi derinleştirme fırsatlarını bulup seçilen refactor'ı planlar; upstream'de açık çağrıyla çalışır. | [mattpocock/skills](https://github.com/mattpocock/skills) | MIT |
| `security-best-practices` | Desteklenen stack'ler için resmi OpenAI secure-default rehberi. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `security-threat-model` | Yalnızca açıkça istendiğinde, repoya dayalı resmi OpenAI threat model'i. | [openai/skills](https://github.com/openai/skills) | Apache-2.0 |
| `frontend-design` | Yeni veya yeniden şekillenen UI için özgün, bilinçli görsel yön ve tipografi. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `webapp-testing` | Lokal web app için browser kanıtı, screenshot ve log. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `web-quality-audit` | Performance, accessibility, SEO ve best-practice kontrolü. | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | MIT |
| `accessibility` | Keyboard, focus, form, ARIA, semantic HTML ve WCAG odaklı inceleme. | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | MIT |
| `test-driven-development` | Implementation öncesi odaklı davranış testleri. | [obra/superpowers](https://github.com/obra/superpowers) | MIT |
| `documentation-and-adrs` | README, ADR ve kalıcı proje dokümantasyonu. | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT |
| `mcp-builder` | MCP tool, schema, transport ve evaluation tasarımı. | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |
| `ai-project-starter` | AI-coding-ready proje context'i, starter docs ve guardrail'ler. | [ucsahinn/ai-project-starter](https://github.com/ucsahinn/ai-project-starter) | MIT |
| `prompt-architect` | Plan-first, approval-aware Codex prompt'ları ve prompt audit'leri. | [ucsahinn/prompt-architect](https://github.com/ucsahinn/prompt-architect) | MIT |
| `ai-skill-create` | Codex skill ve plugin'lerini oluşturma, doğrulama, forward-test ve paketleme. | [ucsahinn/ai-skill-create](https://github.com/ucsahinn/ai-skill-create) | MIT |

Lisans sütunu, sabitlenen commit'te upstream depoda ölçülen lisansı kaydeder;
lock dosyası da aynı değeri tutar, böylece bir pin değişikliği lisansı sessizce
değiştiremez.

### İki Sabitlenmiş Skill'in Bilinen Sınırları

- `improve-codebase-architecture`, upstream `SKILL.md` dosyasında
  `disable-model-invocation: true` taşır. Görev eşleşse bile agent'lar onu
  kendiliğinden seçmez. Açıkça çağır: Codex'te
  `$agentchef:improve-codebase-architecture`, Claude Code'da
  `/agentchef:improve-codebase-architecture`.
- `git-workflow-and-versioning` upstream'de kendini "Use when making any code
  change" diye tanımlar; bu yüzden bir agent onu sıradan düzenlemelerde de
  yükleyebilir. Yüklenmesi bir yetki vermez: AgentChef çalışma sözleşmesi,
  sen istemedikçe asla commit veya push yapılmamasını söyler ve bu kural
  skill'in kontrol listesinden önce gelir.

### Yalnızca Açıkça İstenen Skill'ler

`catalog/skills.json` içinde dört skill `implicitInvocation: false` taşır:
`fetch`, `security-best-practices`, `security-threat-model` ve
`improve-codebase-architecture`. Yalnızca sen adıyla istediğinde kullanılırlar.
1.3.4 ile auto-skill'i bunlardan biri olan bir routing
profili (örneğin `security-best-practices` ile `security-sensitive`) skill'i
kendiliğinden yüklemez; oturum bunu sana önerir. Yukarıdaki iki sabitlenmiş
skill uyarısı geçerliliğini korur.

## 🧰 Katalogda Bulunan Diğer Workflow'lar

AgentChef aşağıdaki isimleri otomatik kurmaz.

<details>
<summary><strong>Uyumluluk takma adları</strong></summary>

Bir takma ad, eski veya çakışan bir ismi bu işin artık sahibi olan kurulu
skill'e yönlendirir. Aynı görevde takma adı ve hedefini birlikte yüklemeyin.

| Takma ad | Bunun yerine |
| --- | --- |
| `codex-chef-operator` | `agentchef-operator` |
| `context-engineering-project-starter` | `ai-project-starter` |
| `codex-skill-forge` | `ai-skill-create` |
| `codex-enterprise-prompt-architect` | `prompt-architect` |
| `investigate` | `systematic-debugging` |
| `incident-triage` | `systematic-debugging` |
| `new-feature` | `test-driven-development` |
| `test-backfill` | `test-driven-development` |
| `security-check` | `security-best-practices` |
| `context-map` | `context-budget-planner` |
| `what-context-needed` | `context-budget-planner` |
| `prompt-engineering-patterns` | `prompt-architect` |
| `playwright` | `webapp-testing` |
| `babysit-pr` | `gh-fix-ci` |
| `impeccable` | `frontend-design` |
| `design-taste-frontend` | `frontend-design` |
| `high-end-visual-design` | `frontend-design` |
| `image-to-code` | `frontend-design` |
| `frontend-skill` | `frontend-design` |
| `refactor-plan` | `improve-codebase-architecture` |
| `request-refactor-plan` | `improve-codebase-architecture` |
| `open-pr` | `git-workflow-and-versioning` |
| `codex-pr-body` | `git-workflow-and-versioning` |
| `git-hygiene` | `git-workflow-and-versioning` |
| `release-verify` | `shipping-and-launch` |

</details>

<details>
<summary><strong>Emekliye ayrılan referanslar</strong></summary>

Bu kayıtlar eski referanslar bir yönlendirme bulsun diye katalogda
`retired: true` ile kalır; yerlerini bir harness skill'i, bir agent rolü ya da
ikisi birlikte alır.

| Emekli isim | Yerine geçen |
| --- | --- |
| `mcp-connectors` | `mcp_integrator` + `mcp-builder` |
| `performance-audit` | `performance_auditor` + `web-quality-audit` |
| `code-review` | `code_reviewer` |
| `sentry-code-review` | `code_reviewer` |
| `web-design-guidelines` | `web-quality-audit` + `accessibility` |
| `ai-prompt-engineering-safety-review` | `prompt-architect` + `security_auditor` |

</details>

<details>
<summary><strong>Opsiyonel manuel referanslar</strong></summary>

- `db-migration-review`, `vercel-react-best-practices`, `vercel-optimize`, `memory-safety-patterns`, ve `vercel-cli-with-tokens` opt-in kalır: framework'e veya
  vendor'a özeldir, credential ister ya da henüz harness karşılığı yoktur.

</details>

## “Katalogda Var” Ne Demek?

- Katalog kaydı incelenmiş metadata'dır; skill'in kurulu olduğunu kanıtlamaz.
- Bundled skill bu repodaki plugin'in içinde yaşar. Codex'e ve Claude Code'a
  yalnızca o plugin üzerinden ulaşır; ikinci bir doğrudan kopya yoktur.
- `install: true` kaydı full install profiline uygun demektir.
- Manuel referans, varsayılan bir skill ile çakışabilir veya credential, vendor
  kurulumu ya da daha özel bir görev gerektirebilir.
- Skill'ler kendi kendine çalışmaz. Codex, görev eşleştiğinde veya sen açıkça
  çağırdığında skill'i seçer.
- Claude Code aynı plugin kaynağını `claude plugin install` ile yükler;
  `~/.claude/skills` altına hiçbir bağlantı kurulmaz, bu yüzden her skill bir
  kez listelenir. Orada bir skill'i `/agentchef:<ad>` ile, başka bir komut
  aynı adı taşımıyorsa yalın `/<ad>` ile çağırırsın. 1.0–1.2 kurulumundan
  kalan bağlantılar için bkz.
  [Claude skill bağlantıları](../kb/claude-skill-links.tr.md).

Makine tarafından okunan kaynak
[`catalog/skills.json`](../catalog/skills.json) dosyasıdır. İncelenmiş kurulum
hedefleri [`catalog/skills-lock.json`](../catalog/skills-lock.json) içinde
tam upstream commit SHA'ları ve tarihli Skills CLI uyumluluk/keşif metadatasıyla
yansıtılır. Kurulumun kendisi doğrulanmış native-copy yolunu kullanır.

[README'ye dön](../README.tr.md) veya [agent'lar](agents.tr.md) ve
[MCP'lerle](mcp-catalog.tr.md) devam et.

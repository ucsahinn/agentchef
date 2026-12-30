import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { recommendProfiles } from "../lib/routing-recommendation.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const board = path.join(root, "scripts", "codex-routing-board.mjs");

function run(...args) {
  return JSON.parse(execFileSync(process.execPath, [board, ...args], { cwd: root, encoding: "utf8" }));
}

test("task routing is deterministic, weighted, bounded, and advisory-only", () => {
  const first = run("--task", "MCP connector OAuth tool allowlist güvenlik", "--json");
  const second = run("--task", "MCP connector OAuth tool allowlist güvenlik", "--json");
  assert.deepEqual(first.taskRecommendation.recommendations, second.taskRecommendation.recommendations);
  assert.equal(first.taskRecommendation.algorithm, "weighted-catalog-v2");
  assert.equal(first.taskRecommendation.recommendations[0].id, "mcp-connector-change");
  assert.equal(first.taskRecommendation.recommendations[0].confidence, "high");
  assert.ok(first.taskRecommendation.recommendations[0].matchedPhrases.includes("mcp connector"));
  assert.ok(first.taskRecommendation.recommendations.length > 0);
  assert.ok(first.taskRecommendation.recommendations.length <= 3);
  assert.ok(first.taskRecommendation.recommendations.every((entry) => entry.advisory === true));
});

test("release and Turkish security signals select their high-priority routes", () => {
  const release = run("--task", "GitHub Release tag oluştur ve origin main push", "--json");
  const security = run("--task", "kimlik yetki parola güvenlik incelemesi", "--json");
  assert.equal(release.taskRecommendation.recommendations[0].id, "release-or-publish");
  assert.equal(security.taskRecommendation.recommendations[0].id, "security-sensitive");
});

test("data systems and onboarding support tasks select their primary coordinators", () => {
  const data = run("--task", "read-only data modeling schema query pipeline analytics data quality source evidence", "--json");
  const support = run("--task", "onboarding support setup diagnostics recovery guidance", "--json");

  assert.equal(data.taskRecommendation.recommendations[0].id, "data-systems");
  assert.equal(data.coordination.primaryCoordinator.name, "backend_coordinator");
  assert.equal(support.taskRecommendation.recommendations[0].id, "onboarding-support");
  assert.equal(support.coordination.primaryCoordinator.name, "devops_coordinator");
});

test("data evidence work keeps its coordinator primary and exposes parent-routed cross-domain handoffs", () => {
  const data = run("--task", "read-only data lineage catalog data quality evidence", "--json");

  assert.equal(data.coordination.primaryCoordinator.name, "backend_coordinator");
  assert.deepEqual(data.profiles.find((profile) => profile.id === "data-systems").crossDomainHandoffs, [
    {
      when: "The task needs database performance measurement, runtime health, or operational diagnostics.",
      toCoordinator: "devops_coordinator",
      via: "parent-routed-handoff",
      action: "Return the question, inspected evidence, conflict, decision needed, and open verification need to the parent for devops_coordinator routing."
    }
  ]);
});

test("equal worker-count routing preserves the first recommended profile's owner", () => {
  const report = run("--task", "onboarding support setup diagnostics recovery guidance", "--json");
  const repeated = run("--task", "onboarding support setup diagnostics recovery guidance", "--json");

  assert.equal(report.coordination.primaryCoordinator.name, "devops_coordinator");
  assert.deepEqual(report.coordination, repeated.coordination);
});

test("unmatched task returns no advisory route", () => {
  const report = run("--task", "zzzxqv unmatched token", "--json");
  assert.deepEqual(report.taskRecommendation.recommendations, []);
  assert.deepEqual(report.profiles, []);
});

const phraseProfile = (phrase) => [{ id: "sample", match: { phrases: [[phrase, 10]] } }];
const fires = (phrase, task) => recommendProfiles(phraseProfile(phrase), task).length > 0;

test("short everyday verbs match in their spoken forms", () => {
  for (const task of ["prd yaz", "prd yazalım", "prd yazar mısın", "prd yazsana", "prd yazıver"]) assert.ok(fires("prd yaz", task), task);
  for (const task of ["onu deploy edelim", "deploy eder misin", "deploy etsene"]) assert.ok(fires("deploy et", task), task);
  assert.ok(fires("siteyi tara", "siteyi tarasana"));
});

test("a refusal or a report of finished work is not a request", () => {
  for (const task of ["prd yazma", "prd yazmayalım", "prd yazmayın", "prd yazdı", "prd yazdım", "prd yazdık", "prd yazmış"]) assert.ok(!fires("prd yaz", task), task);
  for (const task of ["deploy etme", "deploy ettim", "deploy ettiler"]) assert.ok(!fires("deploy et", task), task);
  for (const task of ["hatayı düzelttim", "hatayı düzelttik", "hatayı düzeltmiş", "hatayı düzeltme", "hatayı düzeltmeyin", "hatayı düzeltmeden devam et"]) assert.ok(!fires("hatayi duzelt", task), task);
  for (const task of ["hatayı düzeltsene", "hatayı düzeltir misin", "hatayı düzeltelim", "hatayı düzeltme işini bitir"]) assert.ok(fires("hatayi duzelt", task), task);
});

test("a short verb never matches on its own inflection outside a phrase", () => {
  assert.ok(!fires("yaz", "yazalım"));
  assert.ok(!fires("prd yaz", "prd yazılımı"));
});

test("at most two filler words may stand between the parts of a phrase", () => {
  assert.ok(fires("siteyi tara", "siteyi bi tara"));
  assert.ok(fires("siteyi tara", "siteyi bana bir tara"));
  assert.ok(!fires("siteyi tara", "siteyi bana bir hele tara"));
  assert.ok(!fires("siteyi tara", "siteyi kapat tara"));
});

test("the sentence decides: faults, requests, news, refusals, and approvals", () => {
  const profiles = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8")).profiles;
  const top = (text) => recommendProfiles(profiles, text)[0];
  const high = (text) => (top(text)?.confidence === "high" ? top(text).profile.id : null);
  assert.equal(high("testleri çalıştır"), "verification-run");
  assert.equal(high("menüye arama özelliği ekle"), "bounded-feature");
  assert.equal(high("uygulama açılınca çöküyor"), "bug-root-cause");
  for (const text of ["testleri çalıştırma şimdi", "testleri çalıştırma", "dünkü deploy iyi gitmişti", "evet ekle hallet", "tamam ekle olur"]) assert.equal(high(text), null, text);
});

test("a refused piece of work is silent and the wanted one still speaks", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const high = (task) => recommendProfiles(profiles, task).filter((entry) => entry.confidence === "high").map((entry) => entry.profile.id);
  for (const task of [
    "deploy etme", "sakın deploy etme", "push yapma, ben bakacagim once", "testleri çalıştırma ben bakarım",
    "hatayı düzeltme, sadece anlat", "deploy ettik", "release çıkarıp commit atmayı bitirdik", "deploy nedir",
  ]) assert.deepEqual(high(task), [], task);
  assert.equal(high("push etme önce testleri çalıştır")[0], "verification-run");
  assert.equal(high("pr atmadan once her seyi bi calistir, sonuc ozeti ver")[0], "verification-run");
});

test("an attention opener, a noun use or a later version is no confident request", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const high = (task) => recommendProfiles(profiles, task).filter((entry) => entry.confidence === "high").map((entry) => entry.profile.id);
  for (const task of [
    "bak, dün deploy ettik", "bak dün deploy ettik her şey yolunda", "tag filter çalışıyor", "release date alanını göster",
    "sebebini şimdilik söylemiyorum", "sebebini söyleyemiyorum", "bunu sana söylemiyoruz", "eski cihazın bağlantısı var sunucuya",
    "notları ekibe dağıt", "bunu geri getir", "Ali bugün toplantıya gelmiyor", "diğer sürüme bakarız buna", "paketi kur", "özetle şimdi, sürüm ne oldu",
  ]) assert.deepEqual(high(task), [], task);
  for (const [task, id] of [
    ["giriş formunu güvenlik açısından değerlendir", "security-sensitive"], ["güvenlik açıklarını göster", "security-sensitive"],
    ["giriş ekranını güvenlik açısından değerlendir", "security-sensitive"], ["menüyü küçült", "frontend-ui"],
    ["sunucu bağlantısı kopuyor", "server-operations"], ["yeni sürüme geç", "release-or-publish"], ["mcp bağlantısı kopuyor düzelt", "mcp-connector-change"],
    ["mcp baglantisi kopuyor duzelt", "mcp-connector-change"], ["derleyici hangi satırda patladığını söylemiyor", "bug-root-cause"],
    ["uygulama sonucu söyleyemiyor", "bug-root-cause"], ["programlar hatayı söylemiyorlar", "bug-root-cause"],
    ["mcp sunucu bağlantısı kopuyor", "mcp-connector-change"], ["mcp sunucu bağlantısını düzelt", "mcp-connector-change"],
  ]) assert.equal(high(task)[0], id, task);
});

test("long punctuation runs stay linear", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const started = Date.now();
  recommendProfiles(profiles, `deploy ${".".repeat(200_000)} yap`);
  assert.ok(Date.now() - started < 3000, "a run of dots took seconds");
});

test("work that is not needed, not done, or not about software gets no confident hint", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const high = (task) => recommendProfiles(profiles, task).filter((entry) => entry.confidence === "high").map((entry) => entry.profile.id);
  for (const task of [
    "deploy lazım değil", "plan yapmaya gerek yok", "test yazmana gerek yok", "kod review yapmadım", "testleri yazmadım henüz",
    "kedim yemek yemiyor", "çocuk susmuyor", "karar veremiyorum", "param yetmiyor", "animasyon güzel çalışıyor", "site çok güzel olmuş",
    "sql injection nedir", "kur farkı ne kadar", "geç geldin",
  ]) assert.deepEqual(high(task), [], task);
  assert.equal(high("deploy lazım")[0], "release-or-publish");
  assert.equal(high("deploy etmeye gerek yok testleri çalıştır")[0], "verification-run");
  for (const task of ["login sayfası açılmıyor", "form kaydetmiyor", "testler geçmiyor", "    at Object.<anonymous> (src/login.ts:12:5)\nTypeError: x is undefined"]) {
    assert.equal(high(task)[0], "bug-root-cause", task);
  }
});

test("talk about a word and work that is turned down stay quiet", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const first = (task) => recommendProfiles(profiles, task)[0];
  for (const task of ["seo kelimesi bana hep sihir gibi geliyor", "sql injection ismi ne komik", "yeni özellik istemiyorum şimdilik"]) {
    assert.notEqual(first(task)?.confidence, "high", task);
  }
  for (const [task, id] of [
    ["seo kelimesini başlığa ekle", "seo-web-quality"],
    ["siteyi seo için düzenle, anahtar kelimesi eksik", "seo-web-quality"],
    ["eski arayüzü istemiyorum yeni arayüz tasarla", "frontend-ui"],
  ]) {
    assert.equal(first(task)?.profile.id, id, task);
    assert.equal(first(task)?.confidence, "high", task);
  }
});

test("postponed work and passing remarks stay quiet, and a general route yields to a clear subject", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const routes = (task) => recommendProfiles(profiles, task);
  for (const task of [
    "ya pc yine acilmiyo gibi hissediyom neyse sonra bakarim",
    "bu video fikri iyiymis bence bi dusunecegim",
    "sunucu hetzner de ucuz gercekten ya, guzel fiyat",
    "i think godot is just fun, not asking for anything",
  ]) {
    const [first] = routes(task);
    assert.ok(!first || first.quiet, task);
  }
  for (const task of ["sunucu çöktü acil bak", "pc açılmıyor düzelt"]) {
    const [first] = routes(task);
    assert.ok(first && !first.quiet, task);
  }
  const [first] = routes("readme yi guncelle yeni ozellikleri yaz");
  assert.notEqual(first?.confidence, "high");
});

test("work that is put off or taken back stays quiet, and work asked for now does not", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const speaks = (task) => {
    const [first] = recommendProfiles(profiles, task);
    return Boolean(first && !first.quiet);
  };
  for (const task of [
    "let's park the refactor for now",
    "commit işini iptal et, vazgeçtim",
    "seo konusunu ben halledeceğim, sen karışma",
    "the login page is broken by the way",
    "btw the deploy went fine",
  ]) assert.equal(speaks(task), false, task);
  for (const task of [
    "butonu düzelt, backend'e karışma",
    "yarın demo var, login hatasını düzelt",
    "vazgeçtim, onun yerine readme yaz",
    "btw can you fix the login bug",
    "update the readme by the way",
    "add dark mode to the settings page btw",
    "the deploy went fine, now add dark mode to the settings page",
    "login hatasını düzelt. önceki istekten vazgeçtim",
    "sonra testleri çalıştır ve pushla",
  ]) assert.equal(speaks(task), true, task);
});

test("reading stays fast on a very long pasted prompt", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const start = performance.now();
  for (const task of ["testi calistirma, ".repeat(10_000), "a".repeat(200_000), "et ".repeat(50_000)]) recommendProfiles(profiles, task);
  assert.ok(performance.now() - start < 5_000);
});

test("watching a video is not channel work or editing, and a refused release or database stays out", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "catalog", "routing-profiles.json"), "utf8"));
  const ids = (task) => recommendProfiles(profiles, task).map((item) => item.profile?.id ?? item.id);
  for (const task of ["YouTube videosunu izle, dinle, oku ve özetle", "bu videoyu izle ve özetle", "summarize this video"])
    assert.equal(ids(task)[0], "video-watch-summary", task);
  for (const task of ["Bu ses kaydını videoya çevir", "bu videoyu birebir Türkçeleştir", "videoyu kes ve birleştir"])
    assert.equal(ids(task)[0], "video-edit-render", task);
  assert.equal(ids("youtube kanalım için içerik planı yap")[0], "youtube-channel");
  assert.ok(!ids("release çıkarma").includes("release-or-publish"));
  assert.ok(ids("yeni sürüm çıkar").includes("release-or-publish"));
  assert.ok(!ids("veritabanına dokunma, sadece arayüzü düzelt").includes("database-engineering"));
});

test("words inside a link do not choose the route", () => {
  const { profiles } = JSON.parse(fs.readFileSync(path.join(root, "plugins/agentchef/scripts/routing-index.json"), "utf8"));
  const first = (task) => recommendProfiles(profiles, task, 1)[0]?.profile.id;
  assert.equal(first("müzik botu bu bağlantıyı çalmıyor https://www.youtube.com/watch?v=abc123 hata veriyor düzelt"), "bug-root-cause");
  assert.equal(first("şu kod çalışmıyor https://github.com/x/release-readiness/pull/3"), "bug-root-cause");
  assert.equal(first("https://www.youtube.com/watch?v=abc123"), undefined);
  assert.equal(first("youtube kanalım için bu ay ne yükleyeyim https://youtu.be/abc"), "youtube-channel");
});

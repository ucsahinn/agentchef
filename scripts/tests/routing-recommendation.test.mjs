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

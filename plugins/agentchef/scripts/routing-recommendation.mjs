// Weighted routing recommendation shared by the routing board, `chef --routing
// --task`, the validators, and the plugin's prompt-submit hook (which carries
// a byte-identical copy under plugins/agentchef/scripts). No file, network, or
// process access lives here, so the hook copy stays inert.

const IDENTIFIER = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
export const ROUTING_HINT_MAX_LENGTH = 400;

// NFKD splits İ into I plus a combining dot and strips accents (ç ğ ö ş ü);
// the dotless ı has no decomposition, so it is folded by hand before the
// ASCII lower-casing. Turkish locale lower-casing is avoided on purpose: it
// would turn an ASCII I into ı.
export function normalize(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function tokens(value) {
  return normalize(value).split(" ").filter(Boolean);
}

// Turkish glues case, possessive, plural and verb endings onto the word, so a
// whole-word match misses "siteyi", "veritabanına" or "hızlandırsana". A token
// matches a term when what is left after the stem is a well-formed ending
// (already folded: ı→i, ü→u). Free prefix matching is avoided on purpose:
// "verilen" must not match "veri", nor "planet" match "plan".
const V = "[ae]";
const I = "[iu]";
const COPULA = `(?:ki|k${I}ler|[dt]${I}r|y?s${V}|y?[dt]${I}|y?m${I}s)?`;
const LOCATIVE = `[dt]${V}n?`;
const AFTER_THIRD = `(?:n${I}n?|n${V}|n?${LOCATIVE}|yl${V}|nc${V})?`;
const CASE_C = `(?:${I}|${V}|${LOCATIVE}|${I}n|l${V}|c${V})?`;
const CASE_V = `(?:y${I}|y${V}|${LOCATIVE}|n${I}n|yl${V}|c${V})?`;
const PERSON = `(?:m|n|m${I}z|n${I}z)`;
const PLURAL_TAIL = `l${V}r(?:${I}${AFTER_THIRD}|${I}${PERSON}${CASE_C}|${CASE_C})`;
const nounAfterConsonant = `(?:${PLURAL_TAIL}|${I}${AFTER_THIRD}|${I}${PERSON}${CASE_C}|${CASE_C})${COPULA}`;
const nounAfterVowel = `(?:${PLURAL_TAIL}|s${I}${AFTER_THIRD}|${PERSON}${CASE_C}|${CASE_V})${COPULA}`;
const TENSE = `(?:${I}yor|[dt]${I}|m${I}s|y?${V}c${V}[kg]|${V}r|${I}r|r|m${V}z|m${V}k|m${V}|y?${V}l${I}m|y?${V}y${I}m|s${I}n|s${V}n${V}|s${V}|y?${I}p|y?${V}n|y?${I}n|y?${V}b${I}l${I}r|y?${I}ver(?:s${V}n${V}|${I}r)?)`;
const derived = `[lc]${I}${nounAfterVowel}|(?:s${I}z|l${I}[kg])${nounAfterConsonant}`;
const VERB = `(?:[dt]?${I}[rln]|t|l|n)?(?:m${V}|y?${V}m${V}|m(?=${I}yor))?${TENSE}(?:l${V}r|s${I}n|${I}m|${I}z|s${V}|[dt]${I}|m|k|n|m${I}s${I}n|y${I})?${CASE_V}`;
const whole = (body) => new RegExp(`^(?:${body})$`);
const SHORT_AFTER_CONSONANT = whole(nounAfterConsonant);
// A bare person ending on a short vowel stem is usually another word
// ("verim", "verin"), so only case, plural and third person are accepted.
const SHORT_AFTER_VOWEL = whole(`(?:${PLURAL_TAIL}|s${I}${AFTER_THIRD}|${CASE_V})${COPULA}`);
const LONG_AFTER_CONSONANT = whole(`${nounAfterConsonant}|${derived}|${VERB}`);
const LONG_AFTER_VOWEL = whole(`${nounAfterVowel}|${derived}|${VERB}`);
const SOFTENED = { k: "g", p: "b", t: "d" };
const MIN_STEM = 3;
const LONG_STEM = 5;
const MAX_ENDING = 14;
// Everyday verbs are short, so "yazalım", "açar mısın" or "silsene" would fail
// the noun-only rule above. They take verb endings, but only after another
// word of the same phrase ("prd yaz"), where that word supplies the meaning.
// A plain "do not" ("commit atma") and a report of finished work ("deploy
// ettim", "sayfa yapmis") are not requests and stay out.
const SHORT_VERBS = new Set("ac al at bak bul cek cik ciz coz dok ekle et gec gel gor kes koy kur oku sil sor tara ver yap yaz yuru".split(" "));
// Longer verbs already inflect under the general rule; here they only lose the
// forms that are not requests. "düzeltme" is also a noun ("düzeltme yap"), so
// the bare form counts as a refusal only when it closes the sentence.
const LONG_VERBS = new Set("arastir birlestir calistir cevir degistir denetle derle dogrula duzelt duzenle fixle gelistir gonder guncelle hazirla hizlandir incele iyilestir kaldir karsilastir kurgula olustur planla pushla tasarla temizle yayinla yukle yukselt".split(" "));
const VERB_ENDING = whole(VERB);
const FORBIDDING = whole(`m${V}(?:s${I}n|y${I}n|y${V}l${I}m)?`);
const LONG_FORBIDDING = whole(`m${V}(?:s${I}n|y${I}n|y${V}l${I}m|d${V}n)`);
const BARE_REFUSAL = whole(`m${V}`);
// Words that may still follow a refusal at the end of a sentence: "testleri
// çalıştırma şimdi".
const CLOSERS = new Set("simdi henuz artik daha lutfen kanka sakin bosver".split(" "));
const REPORTING = whole(`(?:[dt]${I}(?:m|n|k|n${I}z|l${V}r)?|m${I}s(?:${I}m|s${I}n|${I}z|l${V}r)?)`);

// Words people drop between the parts of a phrase: "siteyi bi tara".
const FILLERS = new Set("bi bir bana bize hemen hele sunu bunu su bu de da".split(" "));
const MAX_FILLERS = 2;

// True when a longer verb stands in a form that asks for nothing.
function isNoRequest(token, stem, nextWord) {
  if (!LONG_VERBS.has(stem) || !token.startsWith(stem)) return false;
  const ending = token.slice(stem.length);
  return REPORTING.test(ending) || LONG_FORBIDDING.test(ending) || ((nextWord === undefined || CLOSERS.has(nextWord)) && BARE_REFUSAL.test(ending));
}

// null: not one of the short verbs, so the general rule decides.
function isVerbForm(token, stem) {
  if (!SHORT_VERBS.has(stem)) return null;
  const softened = stem === "et" && token.startsWith("ed");
  if (!softened && !token.startsWith(stem)) return null;
  const ending = token.slice(stem.length);
  if (FORBIDDING.test(ending) || REPORTING.test(ending)) return false;
  return token.length <= stem.length + MAX_ENDING && VERB_ENDING.test(ending) ? true : null;
}

function isInflected(token, stem) {
  if (stem.length < MIN_STEM || token.length <= stem.length || token.length > stem.length + MAX_ENDING) return false;
  const last = stem.at(-1);
  const vowel = /[aeiou]/.test(last);
  const long = stem.length >= LONG_STEM;
  if (token.startsWith(stem)) {
    const ending = token.slice(stem.length);
    if (vowel) return (long ? LONG_AFTER_VOWEL : SHORT_AFTER_VOWEL).test(ending);
    return (long ? LONG_AFTER_CONSONANT : SHORT_AFTER_CONSONANT).test(ending);
  }
  if (!token.startsWith(stem.slice(0, -1))) return false;
  const ending = token.slice(stem.length);
  // betik → betiği, kitap → kitabı
  if (SOFTENED[last] === token[stem.length - 1] && /^[aeiu]/.test(ending)) {
    return stem.length > MIN_STEM && (long ? LONG_AFTER_CONSONANT : SHORT_AFTER_CONSONANT).test(ending);
  }
  // ekle → ekliyor
  return /[ae]/.test(last) && stem.length > MIN_STEM && /^[iu]yor/.test(token.slice(stem.length - 1));
}

function taskIndex(normalizedTask) {
  const words = normalizedTask.split(" ").filter(Boolean);
  const byPrefix = new Map();
  words.forEach((word, position) => {
    const key = word.slice(0, MIN_STEM - 1);
    if (!byPrefix.has(key)) byPrefix.set(key, []);
    byPrefix.get(key).push(position);
  });
  return { text: ` ${normalizedTask} `, words, byPrefix };
}

// Returns the positions of every word the phrase covers: exact when the phrase
// stands in the text as written, inflected when its words may carry endings.
function findPhrase(task, phrase) {
  const wanted = normalize(phrase);
  if (!wanted) return null;
  const parts = wanted.split(" ");
  const spans = [];
  const exact = task.text.includes(` ${wanted} `);
  for (const start of task.byPrefix.get(parts[0].slice(0, MIN_STEM - 1)) || []) {
    const span = [];
    let position = start;
    let skipped = 0;
    const fits = parts.every((part, offset) => {
      while (!exact && offset > 0 && skipped < MAX_FILLERS && task.words[position] !== part && FILLERS.has(task.words[position])) {
        position += 1;
        skipped += 1;
      }
      const word = task.words[position];
      span.push(position);
      position += 1;
      return word !== undefined && (word === part || (!exact && !isNoRequest(word, part, task.words[position]) && ((offset > 0 ? isVerbForm(word, part) : null) ?? isInflected(word, part))));
    });
    if (fits) spans.push(span);
  }
  return spans.length ? { exact, spans } : null;
}

// Exact hits always count. An inflected hit counts once per word and only when
// no other entry of the same list already claimed that word, so a catalog that
// spells out "hata" and "hatasi" does not score one word twice.
function matchEntries(task, entries) {
  const found = (entries || []).map(([text, weight]) => ({ text, weight, hit: findPhrase(task, text) })).filter((entry) => entry.hit);
  const claimed = new Set(found.filter((entry) => entry.hit.exact).flatMap((entry) => entry.hit.spans.flat()));
  const inflected = found.filter((entry) => !entry.hit.exact).sort((left, right) => right.weight - left.weight);
  const kept = new Set(found.filter((entry) => entry.hit.exact));
  for (const entry of inflected) {
    const free = entry.hit.spans.find((span) => span.some((position) => !claimed.has(position)));
    if (!free) continue;
    free.forEach((position) => claimed.add(position));
    kept.add(entry);
  }
  return found.filter((entry) => kept.has(entry));
}

function scoreProfile(profile, task, catalogIndex) {
  const phrases = matchEntries(task, profile.match?.phrases);
  const terms = matchEntries(task, profile.match?.terms);
  // An exclude term may be a phrase ("gpt pro report"); it is matched the
  // same way as a positive phrase.
  const excludedTerms = (profile.match?.excludeTerms || []).filter((term) => findPhrase(task, term));
  const score = [...phrases, ...terms].reduce((sum, entry) => sum + entry.weight, 0) - 20 * excludedTerms.length;
  return {
    profile,
    catalogIndex,
    matchedTerms: terms.map((entry) => entry.text),
    matchedPhrases: phrases.map((entry) => entry.text),
    excludedTerms,
    score: Math.max(0, score),
    priority: profile.match?.priority || 0,
  };
}

// "high" needs either a clear lead over the runner-up or a strong single
// signal with no comparable alternative, so one decisive word ("deploy",
// "güvenlik") still routes while two profiles scoring alike do not.
export function confidenceFor(score, nextScore) {
  const noRival = nextScore === undefined;
  if (score >= 12 && (noRival || score - nextScore >= 3)) return "high";
  if (score >= 9 && (noRival || nextScore * 2 <= score)) return "high";
  if (score >= 6) return "medium";
  return "low";
}

// Phrase lists cannot spell out every sentence, so three signals are read from
// the grammar instead. They only settle what the lists left open: a clear match
// from the lists is never replaced by the first two.
//
// 1. A fault report: "gelmiyor", "açılmıyor", "giremiyorum". Verbs of wish,
//    knowledge and feeling take the same ending but describe the speaker.
const FAULT_PROFILE = "bug-root-cause";
const FAULT_WEIGHT = 9;
const FAULT_RIVAL = 11;
const FAULT = whole(`[a-z]{2,}m${I}yo(?:r(?:l${V}r)?)?|[a-z]{2,}${V}m${I}yo(?:ru[mz])?`);
const SPEAKER = /^(?:iste|bil|gerek|anla|sev|inan|hatirla|dusun|uyu|merak|begen|hosla|tani|katil|acik|yetis|farket|konus|ilgilen)/;
// 2. A request: an action verb in the imperative, "-alım", "-sana", "-ır mısın",
//    "-mak lazım". It turns one lone subject word into a clear match. "ekle"
//    and "yap" also feed the general feature profile, so that profile yields to
//    any subject ("menü ekle" is interface work) and wins only without one.
const REQUEST = whole(`(?:y?${I}n(?:${I}z)?|s${V}n${V}|y?${V}l${I}m|y?${I}ver(?:s${V}n${V})?|(?:${I}l|n)?s${I}n)?`);
const ASKED = whole(`(?:[aeiu]?r|y?${V}b${I}l${I}r|m${V}[km]|m${V}m${I}z|m${V}n)`);
const ASKING = /^(?:m[iu](?:s[iu]n(?:[iu]z)?|y[iu]z)?|lazim|gerek|gerekiyor|istiyorum|isterim|istiyoruz)$/;
const REQUEST_LEAD = 3;
// One weak word (weight 5: "izin", "harita") next to a verb is not a subject.
const REQUEST_MINIMUM = 6;
const GENERAL_PROFILE = "bounded-feature";
// "evet ekle" answers a question the session asked; it starts no new work.
const APPROVAL = new Set("evet tamam tamamdir olur ok okay aynen onay onayliyorum yes yep".split(" "));
// Everyday words that only look like a verb plus an imperative ending.
const LOOKALIKES = new Set("kesin sorun yazin gelin kurun".split(" "));
// 3. Finished work told as news ("dün bitirdik, güzel oldu") asks for nothing.
const DONE = /^(?:bitir|hallet|tamamla|yap)[dt][iu][mk]$/;
const PRAISE = /^(?:guzel|iyi|harika|super|efsane|mukemmel|sahane)$/;

function isRequest(words) {
  return words.some((word, position) => {
    if (LOOKALIKES.has(word)) return false;
    for (const verbs of [SHORT_VERBS, LONG_VERBS]) {
      for (const stem of verbs) {
        if (!word.startsWith(stem)) continue;
        const ending = word.slice(stem.length);
        if (REQUEST.test(ending) || (ASKED.test(ending) && ASKING.test(words[position + 1] ?? ""))) return true;
      }
    }
    return false;
  });
}

const isFault = (words) => words.some((word) => FAULT.test(word) && !SPEAKER.test(word));
const isNews = (words) => words.some((word, position) => words[position + 1]?.match(/^m[iu]$/) ? false : DONE.test(word) || (PRAISE.test(word) && /^(?:ol(?:du|mus|mustu)|git(?:ti|mis|misti)|gec(?:ti|mis|misti))$/.test(words[position + 1] ?? "")));

const byRank = (left, right) => right.score - left.score || right.priority - left.priority || left.catalogIndex - right.catalogIndex;
const withConfidence = (entry, position, all) => ({ ...entry, confidence: confidenceFor(entry.score, all[position + 1]?.score) });

function applySentenceSignals(ranked, scored, words) {
  const request = isRequest(words);
  const fault = isFault(words);
  if (!request && !fault && isNews(words)) {
    return ranked.map((entry) => (entry.confidence === "high" ? { ...entry, confidence: "medium" } : entry));
  }
  const faultFirst = fault && ranked[0]?.profile.id === FAULT_PROFILE;
  if (ranked[0]?.confidence === "high" && !faultFirst) return ranked;
  if (fault) {
    const raised = faultFirst && ranked[0].confidence === "high" ? ranked : scored
      .map((entry) => (entry.profile.id === FAULT_PROFILE && !entry.excludedTerms.length ? { ...entry, score: entry.score + FAULT_WEIGHT } : entry))
      .filter((entry) => entry.score > 0)
      .sort(byRank)
      .map(withConfidence);
    // A light subject ("resimler") only says where it breaks, so it is no rival.
    // A strong one ("butona tıklayınca") is work of its own: neither is certain,
    // and the hint names both.
    if (raised[0]?.profile.id === FAULT_PROFILE) {
      if ((raised[1]?.score ?? 0) < FAULT_RIVAL) return [{ ...raised[0], confidence: "high" }, ...raised.slice(1)];
      return raised.map((entry) => (entry.confidence === "high" ? { ...entry, confidence: "medium" } : entry));
    }
  }
  if (!request) return ranked;
  const strong = ranked.filter((entry) => entry.score >= (entry.profile.id === GENERAL_PROFILE ? REQUEST_MINIMUM - 1 : REQUEST_MINIMUM));
  const subjects = ranked.filter((entry) => entry.profile.id !== GENERAL_PROFILE);
  const chosen = strong.find((entry) => entry.profile.id !== GENERAL_PROFILE) ?? strong[0];
  if (!chosen) return ranked;
  const rival = subjects.find((entry) => entry !== chosen);
  if (chosen.profile.id === GENERAL_PROFILE && words.slice(0, 2).some((word) => APPROVAL.has(word))) return ranked;
  if (chosen.score - (rival?.score ?? 0) < (chosen.profile.id === GENERAL_PROFILE ? 1 : REQUEST_LEAD)) return ranked;
  return [{ ...chosen, confidence: "high" }, ...ranked.filter((entry) => entry !== chosen)];
}

export function recommendProfiles(profiles, task, limit = 3) {
  const index = taskIndex(normalize(task));
  // Confidence is judged against the whole ranking, not only the entries that
  // survive the limit, so the last shown entry is not "high" by default.
  const scored = profiles.map((profile, catalogIndex) => scoreProfile(profile, index, catalogIndex));
  const ranked = scored
    .filter((entry) => entry.score > 0)
    .sort(byRank)
    .map(withConfidence);
  return applySentenceSignals(ranked, scored, index.words).slice(0, limit);
}

function identifier(value, label) {
  const text = String(value ?? "");
  if (!IDENTIFIER.test(text)) throw new Error(`${label} is not a catalog identifier.`);
  return text;
}

// A companion is a user-installed agent, skill, or MCP server outside the
// AgentChef catalogs (for example a user's own Godot agent). It may carry one
// namespace ("anthropic-skills:deep-research") and is used only when installed.
const COMPANION = /^(?:[a-z0-9][a-z0-9_.-]{0,31}:)?[a-z0-9][a-z0-9_.-]{0,63}$/;
export function isCompanionIdentifier(value) {
  return typeof value === "string" && COMPANION.test(value);
}
function companion(value, label) {
  if (!isCompanionIdentifier(value)) throw new Error(`${label} is not a companion identifier.`);
  return value;
}

// The one line a routing match turns into: a fixed template filled only with
// validated catalog identifiers, so neither prompt text nor free text from an
// index can reach the model through it. Used by the board, chef --routing
// --task, and the prompt-submit hook, so they cannot disagree.
//
// The Claude form is written as direct instructions ("Skill aracıyla X yükle",
// "Agent: Y"): the advisory "load skill: X" form was followed for only about
// 5-10% of hinted prompts. The closing part gives a written way out, so a wrong
// match costs one line instead of a wrong skill. Companion agents lead the Claude agent list because
// they are the user's own specialists for that domain.
export function formatRoutingHint(entry, { version, cap, target = "codex" }) {
  if (!VERSION.test(String(version))) throw new Error("version must be MAJOR.MINOR.PATCH.");
  if (!Number.isInteger(cap) || cap < 1 || cap > 4) throw new Error("cap must be an integer from 1 to 4.");
  if (!["high", "medium", "low"].includes(entry.confidence)) throw new Error("confidence must be high, medium, or low.");
  if (!["codex", "claude"].includes(target)) throw new Error("target must be codex or claude.");
  const claude = target === "claude";
  const companions = entry.companions || {};
  const companionSkills = (companions.skills || []).map((name) => companion(name, "companion skill"));
  const companionAgents = (companions.agents || []).map((name) => companion(name, "companion agent"));
  const companionMcp = (companions.mcp || []).map((name) => companion(name, "companion MCP server"));
  const parts = [`AgentChef route ${version}: ${identifier(entry.id, "profile id")} (${entry.confidence})`];
  // Claude lists plugin skills and agents under the plugin name, and its Skill and
  // Agent tools accept only that full name. Companions are already full names.
  const pluginName = (name) => (claude ? `agentchef:${name}` : name);
  const primarySkill = entry.autoSkill ? pluginName(identifier(entry.autoSkill, "skill")) : companionSkills[0] || null;
  const suggestOnly = Boolean(entry.autoSkill) && entry.autoSkillMode === "suggest";
  if (primarySkill) {
    if (suggestOnly) parts.push(`suggest skill: ${primarySkill}`);
    else parts.push(claude ? `İLK ADIM: Skill aracıyla ${primarySkill} yükle` : `load skill: ${primarySkill}`);
  }
  const extraSkills = companionSkills.filter((name) => name !== primarySkill).slice(0, 2);
  const extraAt = parts.length;
  if (entry.verifier) {
    const verifier = identifier(entry.verifier, "verifier");
    parts.push(`verifier: ${claude ? pluginName(verifier.replace(/_/g, "-")) : verifier} (${entry.autoVerify === true ? "required" : "suggested"})`);
  }
  const pluginAgents = (entry.agents || []).map((agent) => {
    const name = identifier(agent, "agent");
    return claude ? pluginName(name.replace(/_/g, "-")) : name;
  });
  // Codex has no copy of a user's Claude agents, so companions stay Claude-only.
  const agents = [...(claude ? companionAgents : []), ...pluginAgents].slice(0, Math.min(cap, 2));
  if (agents.length) parts.push(claude ? `Agent: ${agents.join(", ")} (küçük iş değilse kullan)` : `agents: ${agents.join(", ")}`);
  if (companionMcp.length) parts.push(`MCP: ${companionMcp.slice(0, 3).join(", ")}`);
  parts.push(`auto-spawn cap: ${cap}`);
  // A second profile that scored just as strongly: the model picks, the hook does
  // not stay silent about both.
  if (entry.alternative) parts.push(`${claude ? "ikinci aday" : "second candidate"}: ${identifier(entry.alternative, "profile id")}`);
  if (claude) parts.push("uymuyorsa nedenini tek satırda yaz ve geç");
  // Extra skills are the only optional part: drop them one by one when the line is too long.
  const compose = () => [...parts.slice(0, extraAt), ...(extraSkills.length ? [`also: ${extraSkills.join(", ")}`] : []), ...parts.slice(extraAt)].join(" | ");
  while (extraSkills.length && compose().length > ROUTING_HINT_MAX_LENGTH) extraSkills.pop();
  const line = compose();
  if (line.length > ROUTING_HINT_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(line)) throw new Error("hint line out of bounds.");
  return line;
}

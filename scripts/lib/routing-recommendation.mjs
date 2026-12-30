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
const LONG_VERBS = new Set("arastir birlestir calistir cevir cikar degistir denetle derle dinle dogrula dokun duzelt duzenle fixle gelistir gonder guncelle hazirla hizlandir incele iyilestir izle kaldir karsilastir kurgula olustur planla pushla tasarla temizle yayinla yukle yukselt".split(" "));
const VERB_ENDING = whole(VERB);
const FORBIDDING = whole(`m${V}(?:s${I}n|y${I}n|y${V}l${I}m)?`);
const LONG_FORBIDDING = whole(`m${V}(?:s${I}n|y${I}n|y${V}l${I}m|d${V}n)`);
const BARE_REFUSAL = whole(`m${V}`);
// Words that may still follow a refusal at the end of a sentence: "testleri
// çalıştırma şimdi".
const CLOSERS = new Set("simdi henuz artik daha lutfen kanka sakin bosver ben biz sadece once ama cunku bence zaten her sey yolunda sorunsuz tamam".split(" "));
const REPORTING = whole(`(?:[dt]${I}(?:m|n|k|n${I}z|l${V}r)?|m${I}s(?:${I}m|s${I}n|${I}z|l${V}r)?)`);

// Words people drop between the parts of a phrase: "siteyi bi tara".
const FILLERS = new Set("bi bir bana bize hemen hele sunu bunu su bu de da".split(" "));
const MAX_FILLERS = 2;

// "uygula" is a verb, "uygulama" is the app: "uygulamayı aç" names a thing and
// asks for no feature. Only the infinitive still reads as the verb.
const APP_NOUN = /^uygulama(?!k)/;

const closes = (nextWord) => nextWord === undefined || CLOSERS.has(nextWord);

// "araştırma", "inceleme" and "güncelleme" are everyday nouns, so "kod inceleme"
// names the work. They refuse only with an object: "paketleri güncelleme".
const NOUN_VERBS = new Set("arastir degistir dogrula duzelt duzenle gelistir guncelle incele iyilestir karsilastir derle planla".split(" "));
const OBJECT = /^(?:bunu|sunu|onu|[a-z]{2,}[^aeioul][iu])$/;
const bareRefusal = (stem, ending, nextWord, previousWord) => closes(nextWord) && BARE_REFUSAL.test(ending) && (!NOUN_VERBS.has(stem) || OBJECT.test(previousWord ?? ""));

// The speaker says they do not do it: "deploy etmiyorum", "push etmedik". The
// form of ability ("deploy edemiyorum") is a fault and stays out, and so does
// "etmem lazım".
const NOT_DOING = whole(`m(?:${I}yoru[mz]|${V}d${I}[mk]|${V}m|${V}y${I}z|${V}y${V}c${V}(?:k|g${I}[mz]))`);

// A plain "do not": "etme", "çalıştırmayın". The bare form is also a noun
// ("deploy etme işi"), so it counts only where the clause ends. "vermesin" is
// left out: "hata vermesin" asks for a fix.
const REFUSING = whole(`m${V}(?:y${I}n|y${V}l${I}m)`);
function isRefusal(word, nextWord, previousWord) {
  for (const verbs of [SHORT_VERBS, LONG_VERBS]) {
    for (const stem of verbs) {
      const root = stem === "et" && word.startsWith("ed") ? "ed" : stem;
      if (!word.startsWith(root)) continue;
      const ending = word.slice(root.length);
      if (REFUSING.test(ending) || bareRefusal(stem, ending, nextWord, previousWord)) return true;
      if (NOT_DOING.test(ending) && !ASKING.test(nextWord ?? "")) return true;
    }
  }
  return false;
}

// True when a longer verb stands in a form that asks for nothing.
function isNoRequest(token, stem, nextWord, previousWord) {
  if (!LONG_VERBS.has(stem) || !token.startsWith(stem)) return false;
  const ending = token.slice(stem.length);
  return REPORTING.test(ending) || LONG_FORBIDDING.test(ending) || (NOT_DOING.test(ending) && !ASKING.test(nextWord ?? "")) || bareRefusal(stem, ending, nextWord, previousWord);
}

// null: not one of the short verbs, so the general rule decides.
function isVerbForm(token, stem) {
  if (!SHORT_VERBS.has(stem)) return null;
  const softened = stem === "et" && token.startsWith("ed");
  if (!softened && !token.startsWith(stem)) return null;
  const ending = token.slice(stem.length);
  if (FORBIDDING.test(ending) || REPORTING.test(ending) || (NOT_DOING.test(ending) && !/^m[ae]m$/.test(ending))) return false;
  return token.length <= stem.length + MAX_ENDING && VERB_ENDING.test(ending) ? true : null;
}

function isInflected(token, stem) {
  if (stem.length < MIN_STEM || token.length <= stem.length || token.length > stem.length + MAX_ENDING) return false;
  if (stem === "uygula" && APP_NOUN.test(token)) return false;
  // "özellikle" means "especially", not "with the feature".
  if (token === "ozellikle") return false;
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

// Punctuation is dropped from the words, but where a clause ends is kept: in
// "testleri çalıştırma, ben bakarım" the comma is what makes it a refusal. A dot
// inside a name ("next.js", "v1.2") ends nothing. The look-behind starts a run of
// marks only once: without it 100,000 dots cost 21 seconds.
const CLAUSE_END = /(?<![,;:!?.…])[,;:!?.…]+(?=\s|$)|\n+/;
// A stack frame ("at run (build/deploy.js:3:4)") names files, not work. Only the
// fact that there is one counts. The bounds keep a long line cheap.
const STACK_FRAME = /^[ \t]{0,40}at [^\n]{1,300}:\d{1,7}(?::\d{1,7})?\)?[ \t]*$/gm;

function taskIndex(task) {
  const words = [];
  const ends = new Set();
  const source = String(task ?? "");
  const plain = source.replace(/\r\n?/g, "\n").replace(STACK_FRAME, "");
  // The words inside a link describe the page, not the task: a music bot that
  // fails on a YouTube link is not channel work.
  for (const clause of plain.replace(/\bhttps?:\/\/[^\s<>"')\]]+/gi, " ").split(CLAUSE_END)) {
    const found = tokens(clause);
    if (!found.length) continue;
    for (const word of found) words.push(word);
    ends.add(words.length - 1);
  }
  const byPrefix = new Map();
  words.forEach((word, position) => {
    const key = word.slice(0, MIN_STEM - 1);
    if (!byPrefix.has(key)) byPrefix.set(key, []);
    byPrefix.get(key).push(position);
  });
  // The next word of the same clause; undefined where the clause ends.
  const after = (position) => (ends.has(position) ? undefined : words[position + 1]);
  const before = (position) => (ends.has(position - 1) ? undefined : words[position - 1]);
  const hasTrace = plain.length < source.replace(/\r\n?/g, "\n").length;
  return { text: ` ${words.join(" ")} `, words, byPrefix, ends, after, before, hasTrace };
}

// "görsel lazım değil", "deploy etmeye gerek yok"; "lazım değil mi" asks for it.
const isNotNeeded = (words, position) => /^(?:lazim|gerek|gerekli|sart)$/.test(words[position] ?? "") && /^(?:degil|yok)$/.test(words[position + 1] ?? "") && !/^m[iu]$/.test(words[position + 2] ?? "");
const NEEDED_VERB = /^[a-z]{2,}m[ae](?:[yn][ae]|n[iu]z[ae]|m[iu]z[ae]|m[ae])?$/;

// True when the words at these positions are what the user refuses: "push etme",
// "don't deploy", "deploy etmeye gerek yok". They then name no work.
function isRefused(task, span) {
  let position = span.at(-1);
  for (let skipped = 0; skipped < MAX_FILLERS && FILLERS.has(task.after(position)); skipped += 1) position += 1;
  const verb = task.after(position);
  if (verb !== undefined && isRefusal(verb, task.after(position + 1), task.words[position])) return true;
  if (verb !== undefined && (isNotNeeded(task.words, position + 1) || (NEEDED_VERB.test(verb) && task.after(position + 1) !== undefined && isNotNeeded(task.words, position + 2)))) return true;
  const before = span[0] - 1;
  if (before < 0 || task.ends.has(before)) return false;
  const word = task.words[before];
  return word === "dont" || ((word === "t" || word === "not") && /^(?:don|do)$/.test(task.words[before - 1] ?? ""));
}

// Returns the positions of every word the phrase covers: exact when the phrase
// stands in the text as written, inflected when its words may carry endings.
function findPhrase(task, phrase, wantedWork = false) {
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
      return word !== undefined && (word === part || (!exact && !isNoRequest(word, part, task.after(position - 1), task.before(position - 1)) && ((offset > 0 ? isVerbForm(word, part) : null) ?? isInflected(word, part))));
    });
    if (fits && !(wantedWork && isRefused(task, span))) spans.push(span);
  }
  return spans.length ? { exact, spans } : null;
}

// Exact hits always count. An inflected hit counts once per word and only when
// no other entry of the same list already claimed that word, so a catalog that
// spells out "hata" and "hatasi" does not score one word twice.
function matchEntries(task, entries) {
  const found = (entries || []).map(([text, weight]) => ({ text, weight, hit: findPhrase(task, text, true) })).filter((entry) => entry.hit);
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
const FAULT_RIVAL = 9;
const FAULT = whole(`[a-z]{2,}m${I}yo(?:r(?:l${V}r)?)?|[a-z]{2,}${V}m${I}yo(?:ru[mz])?`);
const SPEAKER = /^(?:iste|soyle(?=[a-z]*yoru[mz]$)|bil(?!d)|gerek|anla(?!sil)|sev|inan|hatirla|dusun|uyu(?!s)|merak|begen|hosla|tani(?!ml|n)|katil(?!amiyor$)|acik|yetis|farket|konus(?!muyor$)|ilgilen)/;
// "param yetmiyor", "hoşuma gitmiyor": the owner of the trouble is the speaker.
const PERSONAL = /^(?:param(?:iz)?|vaktim(?:iz)?|zamanim(?:iz)?|omrum|hosuma|canim|keyfim|aklim[ai]?|kafam|icim(?:den)?|moralim|sabrim)$/;
// Told in the past, only verbs that describe software: "yüklenmedi" is a fault,
// "gelmedi" may be a person.
const PAST_FAULT = /^(?:calis|acil|yuklen|baglan|kaydedil|kaydol|guncellen|gonderil|silin|derlen|gorun|tamamlan|kurul)m[ae]d[iu](?:l[ae]r)?$/;
// 2. A request: an action verb in the imperative, "-alım", "-sana", "-ır mısın",
//    "-mak lazım". It turns one lone subject word into a clear match. "ekle"
//    and "yap" also feed the general feature profile, so that profile yields to
//    any subject ("menü ekle" is interface work) and wins only without one.
const REQUEST = whole(`(?:y?${I}n(?:${I}z)?|s${V}n${V}|y?${V}l${I}m|y?${I}ver(?:s${V}n${V})?|(?:${I}l|n)?s${I}n)?`);
const ASKED = whole(`(?:[aeiu]?r|y?${V}b${I}l${I}r|m${V}[km]|m${V}m${I}z|m${V}n)`);
const ASKING = /^(?:m[iu](?:s[iu]n(?:[iu]z)?|y[iu]z)|lazim|gerek|gerekiyor|istiyorum|isterim|istiyoruz)$/;
// Verbs that ask for something but name no routed work of their own.
const ASKING_VERBS = new Set((
  "acikla anlat artir ayarla ayir azalt bagla baslat bitir buyut daralt degerlendir dondur donustur durdur dusur engelle filtrele genislet gizle "
  + "goster grupla guclendir hallet hesapla hizala indir kapat karart kaydet kaydir kilitle kisalt kopyala kucult listele onar ortala "
  + "parlat paylas renklendir sadelestir sec sifirla sinirla sirala tamamla tasi uzat yapistir yavaslat yenile"
).split(" "));
const REQUEST_LEAD = 3;
// One weak word (weight 5: "izin", "harita") next to a verb is not a subject.
const REQUEST_MINIMUM = 6;
const GENERAL_PROFILE = "bounded-feature";
const GENERAL_RIVAL = 9;
// "evet ekle" answers a question the session asked; it starts no new work.
const APPROVAL = new Set("evet tamam tamamdir olur ok okay aynen onay onayliyorum yes yep".split(" "));
// Everyday words that only look like a verb plus an imperative ending.
const LOOKALIKES = new Set("kesin sorun yazin gelin kurun".split(" "));
// "at" is also an English preposition: "look at the page".
const ENGLISH_AFTER_AT = /^(?:the|an?|this|that|my|our|least|all|first|once)$/;
// 3. A sentence that asks for nothing: finished work told as news ("dün
//    bitirdik, güzel oldu"), a refusal ("push etme"), a report ("deploy ettik"),
//    a definition ("deploy nedir") or praise ("godot güzel motor ya").
const DONE = /^(?:bitir|hallet|tamamla|yap)[dt][iu][mk]$/;
const PRAISE = /^(?:guzel|iyi|harika|super|efsane|mukemmel|sahane)$/;

// "geç", "yaz", "kur" and "at" are also "late", "summer", "rate" and "horse":
// the bare stem asks for something only at either end of its clause.
const HOMOGRAPHS = new Set("at gec kur yaz".split(" "));
const DEGREE = /^(?:cok|daha|en|biraz|bu)$/;
function isBareNoun(task, position) {
  const word = task.words[position];
  if (!HOMOGRAPHS.has(word)) return false;
  const previous = task.before(position);
  if (previous !== undefined && DEGREE.test(previous)) return true;
  return previous !== undefined && !closes(task.after(position)) && task.after(position) !== "ve";
}

// "bak, dün deploy ettik": an opening "look" only calls for attention. With an
// object before it ("loglara bak") it is the work.
const isOpener = (task, position) => task.words[position] === "bak" && task.before(position) === undefined;

function isRequest(task) {
  const { words } = task;
  return words.some((word, position) => {
    if (isNotNeeded(words, position)) return false;
    if (isBareNoun(task, position) || isOpener(task, position)) return false;
    if (LOOKALIKES.has(word) || (word === "at" && ENGLISH_AFTER_AT.test(words[position + 1] ?? ""))) return false;
    for (const verbs of [SHORT_VERBS, LONG_VERBS, ASKING_VERBS]) {
      for (const stem of verbs) {
        if (!word.startsWith(stem)) continue;
        const ending = word.slice(stem.length);
        if (REQUEST.test(ending) || (ASKED.test(ending) && ASKING.test(words[position + 1] ?? ""))) return true;
      }
    }
    return false;
  });
}

// "hata vermiyor" is good news. Nearly every other "-mıyor" in a coding session
// reports a fault ("eşyalar satılmıyo"), so only verbs of living things and of the
// mind ("kedim yemek yemiyor"), and opinions ("bence olmuyor"), stay out.
const TROUBLE = /^(?:hata|sorun|uyari|problem|bug|error)(?:si|i|lar|ler|lari)?$/;
// People also "do not use" a feature and "do not come" to a meeting.
const NOT_SOFTWARE = /^(?:(?:ye|sus|kullan)m[iu]yo|yapam|karar)/;
const ATTENDED = /^(?:toplanti|is|okul|ev|ders|ofis|yan[iu]m|randevu)(?:y?[ae]|[ae])$/;
const isFault = (task) => task.hasTrace || task.words.some((word, position) => {
  const { words } = task;
  if (PAST_FAULT.test(word)) return !/^m[iu]$/.test(words[position + 1] ?? "");
  if (!FAULT.test(word) || SPEAKER.test(word) || PERSONAL.test(words[position - 1] ?? "") || ATTENDED.test(words[position - 1] ?? "") || words[position - 1] === "karar" || TROUBLE.test(words[position - 1] ?? "")) return false;
  return !NOT_SOFTWARE.test(word) && !words.includes("bence");
});
const isNews = (words) => words.some((word, position) => words[position + 1]?.match(/^m[iu]$/) ? false : DONE.test(word) || (PRAISE.test(word) && /^(?:ol(?:du|mus|mustu)|git(?:ti|mis|misti)|gec(?:ti|mis|misti))$/.test(words[position + 1] ?? "")));

const REPORT = whole(`[dt]${I}[mk]`);
// "gördüm", "buldum", "aldım" usually open a story that still wants an answer.
const STORY_VERBS = new Set(["al", "gor", "bul"]);
// Finished work without a speaker: "deploy edildi", "pr birleştirildi", "hepsi
// bitti". "silindi" may be the trouble itself and stays out.
const PASSIVE_REPORT = whole(`${I}?[ln](?:[dt]${I}|m${I}s)`);
const FINISHED = /^(?:bitti|bitmis|tamamlandi|tamamlanmis|halloldu|gecti)$/;
function isReportWord(word) {
  if (DONE.test(word) || FINISHED.test(word)) return true;
  return [...SHORT_VERBS, ...LONG_VERBS].some((stem) => {
    if (STORY_VERBS.has(stem) || stem === "sil") return false;
    const root = stem === "et" && word.startsWith("ed") ? "ed" : stem;
    if (!word.startsWith(root)) return false;
    const ending = word.slice(root.length);
    return REPORT.test(ending) || PASSIVE_REPORT.test(ending);
  });
}
// Any clause may carry the report: "dün deploy ettik, her şey yolunda".
function endsWithReport(task) {
  return [...task.ends].some((end) => {
    let last = end;
    while (last > 0 && !task.ends.has(last - 1) && CLOSERS.has(task.words[last])) last -= 1;
    return isReportWord(task.words[last]);
  });
}
// "hata vermiyor", "sorun yok": all is well, unless a "but" follows.
const isFine = (words) => !words.some((word) => /^(?:ama|fakat|ancak|but)$/.test(word)) && words.some((word, position) => TROUBLE.test(word) && /^(?:yok|kalmadi|(?:ver|cik|al)mi?yor(?:um|uz)?)$/.test(words[position + 1] ?? ""));

const PRAISE_WORDS = 5;
const DEFINITION_WORDS = 3;
function isPraise(words) {
  if (words.length > PRAISE_WORDS || words.some((word) => ASKING.test(word) || /^(?:olsun|m[iu])$/.test(word))) return false;
  return words.some((word, position) => PRAISE.test(word) && !/^bir?$/.test(words[position + 1] ?? ""));
}
const isDefinition = (words) => words.some((word, position) => word === "ne" && words[position + 1] === "demek") || (/^(?:nedir|ne)$/.test(words.at(-1)) && /^fark[il]?/.test(words.at(-2) ?? "")) || (words.length <= DEFINITION_WORDS && words.at(-1) === "nedir");

// "refactor kelimesinin türkçesi yok mu" talks about the word, not about the work.
// "anahtar kelimesi" is a search keyword, which is work.
const NAMED_WORD = /^(?:kelimesi|sozcugu|terimi)(?:n|ni|ne|nin|nden|nde)?$/;
const ODD_NAME = /^(?:komik|tuhaf|garip|sacma|havali)$/;
const isWordTalk = (words) => words.some((word, position) => (NAMED_WORD.test(word) && !words[position - 1]?.startsWith("anahtar"))
  || (/^(?:ismi|adi)$/.test(word) && words.some((other) => ODD_NAME.test(other))));
// "yeni özellik istemiyorum" turns the work down, unless it names what is wanted instead
// or goes on at length ("eksik istemiyorum, hepsini bitirince yayına çıkar").
const isTurnedDown = (words) => words.slice(-4).some((word) => /^istem(?:iyor(?:um|uz)|iyom|em|eyiz)$/.test(word))
  && !words.some((word) => /^(?:olsun|olsunlar|olmali|istiyorum|istiyoruz|yerine)$/.test(word));

// "neyse sonra bakarım", "bir düşüneceğim", "biraz dinleneyim", "not asking for
// anything": the speaker puts it off, even when the sentence names a fault.
const PUT_OFF = /^(?:dusune(?:ce[gk]im|cem|yim)|dinlen(?:eyim|ecegim|cem))$/;
// "yarın sunucuya bakarız", "push'u sonraya bırakalım", "let's park it for now".
const LATER = /^(?:sonra(?:ya)?|yarin(?:a)?|haftaya|aksam(?:a)?|park|shelve|postpone)$/;
const LEFT_FOR_LATER = /^(?:bakar(?:im|iz)|hallederi[mz]|ugrasiri[mz]|birak(?:alim|tim|tik|iyorum|iyoruz)|ertele(?:yelim|dim|dik)|kalsin|now|later)$/;
const isPutOff = (words) => words.slice(-4).some((word, position, tail) => PUT_OFF.test(word)
  || (word === "sonra" && /^(?:bakar(?:im|iz)|hallederi[mz]|ugrasiri[mz])$/.test(tail[position + 1] ?? "")))
  || words.some((word, position) => word === "not" && words[position + 1] === "asking")
  || words.some((word, position) => LATER.test(word) && words.slice(position + 1, position + 4).some((other) => LEFT_FOR_LATER.test(other)));
// "çok ucuz ya", "algoritması çok saçma": a remark about price or taste.
const REMARK = /^(?:ucuz|pahali|sacma|berbat)$/;
const REMARK_WORDS = 8;
const isRemark = (words) => words.length <= REMARK_WORDS && words.some((word) => REMARK.test(word)) && words.some((word) => /^(?:ya|yaw|yav|be|valla|gercekten)$/.test(word));

// "vazgeçtim", "ben halledeceğim, sen karışma": the speaker takes the work back,
// even when the sentence carries an imperative ("commit işini iptal et, vazgeçtim").
// "backend'e karışma" alone only limits a request and takes nothing back.
const OWN_WORK = /^(?:halled|yap|bak|ugras)[a-z]*(?:[ae]c[ae][gk]im|[iu]cam|[iu]cem|icam|icem)$/;
// "önceki istekten vazgeçtim" drops an older request, not the one beside it.
const isTakenBack = (words) => (/^vazgec(?:tim|tik)$/.test(words.at(-1) ?? "") && !words.slice(-4).some((word) => /^(?:onceki|eski|demin(?:ki)?)$/.test(word)))
  || (/^karisma(?:yin)?$/.test(words.at(-1) ?? "") && words.some((word) => OWN_WORK.test(word)))
  || (words.slice(-2).join(" ") === "for now" && words.slice(0, 3).some((word) => /^(?:park|shelve|skip|leave)$/.test(word)));
// "the server is on hetzner by the way", "yesterday's deploy went fine": told in passing.
const ENGLISH_ASK = /^(?:can|could|would|please|should|fix|why|how|what|but)$/;
// "update the readme by the way", "…went fine, now add dark mode": an imperative
// that opens a clause is work, however casually it is told.
const ENGLISH_IMPERATIVE = /^(?:add|build|change|check|clean|create|deploy|implement|improve|make|migrate|move|refactor|release|remove|rename|review|run|test|translate|update|upgrade|write)$/;
const CLAUSE_LEAD = /^(?:now|then|also|and|lets|btw|way)$/;
const opensWithOrder = ({ words, ends }) => words.some((word, position) => ENGLISH_IMPERATIVE.test(word)
  && (position === 0 || ends.has(position - 1) || CLAUSE_LEAD.test(words[position - 1]))
  && !/^(?:went|was|is|has)$/.test(words[position + 1] ?? ""));
const isAside = (task) => isToldInPassing(task.words) && !opensWithOrder(task);
const isToldInPassing = (words) => !words.some((word) => ENGLISH_ASK.test(word))
  && (words.at(-1) === "btw" || words.slice(-3).join(" ") === "by the way"
    || words.some((word, position) => word === "went" && /^(?:fine|well|great|ok|okay|smoothly)$/.test(words[position + 1] ?? "")));

function asksNothing(task, topId) {
  const { words } = task;
  if (isWordTalk(words) || isTurnedDown(words) || isRemark(words) || isAside(task)) return true;
  if (isNews(words) || isPraise(words) || isFine(words) || words.some((_, position) => isNotNeeded(words, position))) return true;
  if (words.some((word, position) => isRefusal(word, task.after(position), task.before(position)))) return true;
  // "sorun nedir" and "hatayı düzelttim" still talk about a fault.
  return topId !== FAULT_PROFILE && (endsWithReport(task) || isDefinition(words));
}

const byRank = (left, right) => right.score - left.score || right.priority - left.priority || left.catalogIndex - right.catalogIndex;
const withConfidence = (entry, position, all) => ({ ...entry, confidence: confidenceFor(entry.score, all[position + 1]?.score) });

// "readme yi güncelle, yeni özellikleri yaz": "new feature" outscores the work
// it only describes, so a clear subject beside it keeps both in the hint.
const isGeneralOverSubject = (ranked) => ranked[0]?.profile.id === GENERAL_PROFILE && (ranked[1]?.score ?? 0) >= GENERAL_RIVAL;

function applySentenceSignals(ranked, scored, task) {
  const { words } = task;
  const request = isRequest(task);
  const fault = isFault(task);
  if (isTakenBack(words) || (!request && (isPutOff(words) || (!fault && asksNothing(task, ranked[0]?.profile.id))))) {
    return ranked.map((entry) => ({ ...entry, quiet: true, confidence: entry.confidence === "high" ? "medium" : entry.confidence }));
  }
  const faultFirst = fault && ranked[0]?.profile.id === FAULT_PROFILE;
  if (isGeneralOverSubject(ranked)) return ranked.map((entry) => (entry.confidence === "high" ? { ...entry, confidence: "medium" } : entry));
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

// True when the text wants something done or reports a fault, whatever it is
// about. The hint asks this when only the project folder names the subject.
export function asksForWork(text) {
  const task = taskIndex(text);
  if (isTakenBack(task.words)) return false;
  return isRequest(task) || (isFault(task) && !isPutOff(task.words) && !asksNothing(task));
}

export function recommendProfiles(profiles, task, limit = 3) {
  const index = taskIndex(task);
  // Confidence is judged against the whole ranking, not only the entries that
  // survive the limit, so the last shown entry is not "high" by default.
  const scored = profiles.map((profile, catalogIndex) => scoreProfile(profile, index, catalogIndex));
  const ranked = scored
    .filter((entry) => entry.score > 0)
    .sort(byRank)
    .map(withConfidence);
  return applySentenceSignals(ranked, scored, index).slice(0, limit);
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
// match costs one line instead of a wrong skill. Companion agents lead the agent list because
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
  // Codex names its agents with underscores; the caller drops companions that are not installed there.
  const ownAgents = claude ? companionAgents : companionAgents.map((name) => name.replace(/-/g, "_"));
  const agents = [...ownAgents, ...pluginAgents].slice(0, Math.min(cap, 2));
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

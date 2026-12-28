// The task brief and handoff contract shared by agents (Claude, Codex, and
// their subagents). A brief is plain Markdown with one labeled field per
// section; English and Turkish labels are both accepted, so a brief written
// in either language parses the same way.
//
//   Goal / Hedef                                   what done means for the user
//   Evidence / Kanıt                               commands, paths, observations
//   Scope / Kapsam (write scope / yazma kapsamı)   what may change
//   Boundaries / Sınırlar                          what must not change
//   Done when / Bitti kriteri                      checkable acceptance
//   Return format / Dönüş biçimi                   the handoff fields below
//   User's words / Kullanıcının özgün cümlesi      the user's request, verbatim
//
// A handoff returns: Outcome / Sonuç, Evidence / Kanıt, Changed scope /
// Değişen kapsam, Risk, Open questions / Açık soru, Next verification /
// Sıradaki doğrulama.

export const BRIEF_FIELDS = Object.freeze([
  { key: "goal", labels: ["Goal", "Hedef"] },
  { key: "evidence", labels: ["Evidence", "Kanıt", "Kanit"] },
  { key: "scope", labels: ["Write scope", "Scope", "Yazma kapsamı", "Yazma kapsami", "Kapsam"] },
  { key: "boundaries", labels: ["Boundaries", "Sınırlar", "Sinirlar"] },
  { key: "doneWhen", labels: ["Done when", "Bitti kriteri"] },
  { key: "returnFormat", labels: ["Return format", "Dönüş biçimi", "Donus bicimi", "Dönüş", "Donus"] },
  { key: "userWords", labels: ["User's words", "User words", "Kullanıcının özgün cümlesi", "Kullanicinin ozgun cumlesi"] },
  { key: "environmentTraps", labels: ["Environment traps", "Ortam tuzakları", "Ortam tuzaklari"], optional: true },
  { key: "isolation", labels: ["Isolation", "İzolasyon", "Izolasyon"], optional: true }
]);

export const HANDOFF_FIELDS = Object.freeze([
  { key: "outcome", labels: ["Outcome", "Sonuç", "Sonuc"] },
  { key: "evidence", labels: ["Evidence", "Kanıt", "Kanit"] },
  { key: "changedScope", labels: ["Changed scope", "Değişen kapsam", "Degisen kapsam"] },
  { key: "risk", labels: ["Risks", "Risk", "Riskler"] },
  { key: "openQuestions", labels: ["Open questions", "Open question", "Unresolved questions", "Açık sorular", "Acik sorular", "Açık soru", "Acik soru"] },
  { key: "nextVerification", labels: ["Next verification", "Next verification need", "Sıradaki doğrulama", "Siradaki dogrulama", "Sonraki doğrulama", "Sonraki dogrulama"] },
  { key: "verdict", labels: ["Verdict", "Sonuç sınıfı", "Sonuc sinifi"], optional: true },
  { key: "mutationCheck", labels: ["Mutation check", "Mutasyon kontrolü", "Mutasyon kontrolu"], optional: true },
  { key: "decisions", labels: ["Decisions", "Kararlar"], optional: true, note: true },
  { key: "assumptions", labels: ["Assumptions", "Varsayımlar", "Varsayimlar"], optional: true, note: true }
]);

const VERDICTS = new Map([
  ["verified", "VERIFIED"], ["dogrulandi", "VERIFIED"],
  ["refuted", "REFUTED"], ["curutuldu", "REFUTED"],
  ["unmeasured", "UNMEASURED"], ["olculemedi", "UNMEASURED"],
  ...["pass", "warn", "partial", "blocked", "fail"].map((value) => [value, value.toUpperCase()])
]);

function normalizeVerdict(value) {
  return VERDICTS.get(fold(value.trim()).normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ?? null;
}

function isMutationCheckValid(value) {
  const trimmed = value.trim();
  return /^none\s*-\s*\S[\s\S]*$/i.test(trimmed) || trimmed.split(/\s*,\s*/).some((token) => /[\\/.]/.test(token));
}

export function validateVerdictAndMutation(text) {
  const parsed = parseFields(text, HANDOFF_FIELDS);
  const verdict = normalizeVerdict(parsed.fields.verdict ?? "");
  const mutationCheck = parsed.fields.mutationCheck ?? "";
  const errors = [];
  if (!verdict) errors.push("Verdict must be one of VERIFIED, REFUTED, UNMEASURED, PASS, WARN, PARTIAL, BLOCKED, FAIL.");
  if (!isMutationCheckValid(mutationCheck)) errors.push("Mutation check must describe changed paths or use none - <reason>.");
  return { verdict, mutationCheck, errors };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Turkish lower-casing turns "I" into a dotless "ı", so "EVIDENCE" would not
// match "evidence"; both sides fold the same way.
function fold(text) {
  return text.toLocaleLowerCase("tr").replace(/ı/g, "i");
}

// A field starts on a line that is the label, optionally as a Markdown
// heading, a bullet or numbered list item, or bold text, followed by ":" or
// the end of the line. A bilingual label ("Kapsam / Yazma kapsamı",
// "Goal (Hedef)") counts as its first label.
function labelPattern(fields) {
  const labels = fields.flatMap((field) => field.labels.map((label) => ({ key: field.key, label })))
    .sort((left, right) => right.label.length - left.label.length);
  // Lines are matched in folded form, so "DÖNÜŞ BİÇİMİ" and "EVIDENCE" find
  // their labels; the value is then cut from the original line.
  const alternatives = labels.map(({ label }) => escapeRegExp(fold(label))).join("|");
  const pattern = new RegExp(`^\\s*(?:#{1,6}\\s*|[-*]\\s+|\\d+[.)]\\s+)?(?:\\*\\*)?(${alternatives})(?:\\*\\*)?(?:\\s*(?:/\\s*(?:\\*\\*)?(?:${alternatives})(?:\\*\\*)?|\\(\\s*(?:${alternatives})\\s*\\)))*(?:\\*\\*)?\\s*(?:[:：]\\s*(?:\\*\\*)?\\s*(.*))?$`, "ud");
  const keyFor = new Map(labels.map(({ key, label }) => [fold(label), key]));
  return { pattern, keyFor };
}

// Strict readers need the verdict and the mutation check; notes stay optional.
function isRequired(field, strict) {
  return !field.optional || (strict && !field.note);
}

function parseFields(text, fields, { strict = false } = {}) {
  const { pattern, keyFor } = labelPattern(fields);
  const values = {};
  let current = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const folded = fold(line);
    const match = pattern.exec(folded);
    if (match) {
      current = keyFor.get(match[1]);
      if (!current) continue;
      const start = match.indices[2]?.[0];
      // Folding keeps Turkish text the same length; if it ever did not, keep
      // the folded value rather than a misaligned slice.
      const value = start === undefined ? "" : folded.length === line.length ? line.slice(start) : match[2];
      values[current] = values[current] ? `${values[current]}\n${value}` : value;
      continue;
    }
    if (current) values[current] = `${values[current]}\n${line}`;
  }
  const trimmed = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
  const required = fields.filter((field) => isRequired(field, strict));
  const missing = required.filter((field) => !trimmed[field.key]).map((field) => field.labels[0]);
  const warnings = [];
  if (trimmed.verdict && !normalizeVerdict(trimmed.verdict)) warnings.push(`Unknown verdict: ${trimmed.verdict}`);
  else if (trimmed.verdict) trimmed.verdict = normalizeVerdict(trimmed.verdict);
  return { ok: missing.length === 0, fields: trimmed, missing, warnings };
}

export function parseBrief(text) {
  const json = parseJsonFields(text, BRIEF_FIELDS);
  if (json) return json;
  return parseFields(text, BRIEF_FIELDS);
}

export function parseHandoff(text, { strict = false } = {}) {
  const json = parseJsonFields(text, HANDOFF_FIELDS, { strict });
  if (json) return json;
  return parseFields(text, HANDOFF_FIELDS, { strict });
}

function parseJsonFields(text, fields, { strict = false } = {}) {
  if (typeof text !== 'string' || !text.trimStart().startsWith('{')) return null;
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, fields: {}, missing: ['Valid JSON'], warnings: [] }; }
  const allowed = new Set(fields.map(field => field.key));
  const invalid = Object.keys(data).filter(key => !allowed.has(key) || typeof data[key] !== 'string' || !data[key].trim());
  const missing = fields.filter(field => isRequired(field, strict) && !data[field.key]?.trim?.()).map(field => field.labels[0]);
  return { ok: !invalid.length && !missing.length, fields: data, missing: [...missing, ...invalid.map(key => `Invalid JSON field: ${key}`)], warnings: [] };
}

// Export schemas from the same field registry as brief-check/handoff-check.
// Optional Markdown fields remain optional; strict CLI consumers may require them.
export function contractSchema(kind) {
  const fields = kind === "brief" ? BRIEF_FIELDS : kind === "handoff" ? HANDOFF_FIELDS : null;
  if (!fields) throw new Error(`Unknown contract kind: ${kind}`);
  return { type: "object", additionalProperties: false,
    required: fields.filter(field => !field.optional).map(field => field.key),
    properties: Object.fromEntries(fields.map(field => [field.key, { type: "string", minLength: 1, description: field.labels[0] }])) };
}

// Brief lint (G13, H15): checks that go past field presence. A worker only sees its worktree, so a file the brief points
// at that is missing there sends the worker searching; and a "Done when" without a command has no stop condition the
// worker can run. Referenced files come from Goal and Evidence only; anything inside the write scope may be created by
// the worker and is not required to exist yet.
const RUNNERS = /^(?:npm(?:\.cmd)?|npx(?:\.cmd)?|node|pnpm|yarn|bun|deno|pytest|python3?|pip|cargo|go|dotnet|godot|git|rg|make|gradle|mvn|pwsh|powershell|bash|sh|tsc|eslint|vitest|jest|coordination-board|team-run)\b/i;
// Product names spelled like a file. Only the capitalised product spelling is skipped, and never with a folder before it.
const PRODUCT_NAMES = new Set(["Node.js", "Next.js", "Nuxt.js", "Vue.js", "React.js", "Express.js", "Nest.js", "Three.js", "Chart.js", "D3.js", "Ember.js", "Backbone.js", "Alpine.js", "Moment.js"]);
const PATH_TOKEN = /(?:^|[\s`'"(\[])((?:[A-Za-z0-9_.@-]+\/)+[A-Za-z0-9_.@-]+\.[A-Za-z0-9]{1,6}|[A-Za-z0-9_@-][A-Za-z0-9_.@-]*\.(?:mjs|cjs|js|ts|tsx|jsx|json|md|toml|ya?ml|py|gd|cs|ps1|sh|sql|html|css|tscn))(?=$|[\s`'",;)\]:])/g;

export function doneWhenCommands(text) {
  const commands = [];
  for (const span of String(text ?? "").matchAll(/`([^`\n]+)`/g)) if (RUNNERS.test(span[1].trim())) commands.push(span[1].trim());
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const bare = line.replace(/^\s*(?:[-*]\s+|\d+[.)]\s+)?(?:`)?/, "").trim();
    if (RUNNERS.test(bare) && !commands.some((command) => bare.startsWith(command))) commands.push(bare.replace(/`.*$/, "").trim());
  }
  return commands;
}

export function briefReferencedFiles(fields, writeScope = []) {
  const scope = [...writeScope, ...String(fields.scope ?? "").split(/[\s,;]+/)]
    .map((entry) => entry.replace(/^[`'"]+|[`'",.;]+$/g, "").replaceAll("\\", "/").replace(/\/+$/, "")).filter((entry) => entry && entry !== "." );
  const found = new Set();
  for (const text of [fields.goal, fields.evidence]) {
    for (const match of String(text ?? "").matchAll(PATH_TOKEN)) {
      const file = match[1].replaceAll("\\", "/").replace(/^\.\//, "");
      if (/^(?:[A-Za-z]:|~|\/)/.test(file) || file.includes("://") || file.split("/").includes("..")) continue;
      if (PRODUCT_NAMES.has(match[1])) continue;
      if (scope.some((entry) => file === entry || file.startsWith(`${entry}/`))) continue;
      found.add(file);
    }
  }
  return [...found];
}

export function lintBrief(fields, { fileExists = null, writeScope = [], maxScopePaths = 8 } = {}) {
  const errors = [], warnings = [];
  const doneCommands = doneWhenCommands(fields.doneWhen);
  if (!doneCommands.length) errors.push("Done when must name at least one command and its expected result, such as `npm test` -> exit 0 (a Done-when table of command -> expected).");
  const referenced = briefReferencedFiles(fields, writeScope);
  const missingFiles = typeof fileExists === "function" ? referenced.filter((file) => !fileExists(file)) : [];
  if (missingFiles.length) errors.push(`Referenced files are missing in the worktree: ${missingFiles.join(", ")}. Commit them, plan with --snapshot, or point the brief at a file that exists.`);
  const scopeEntries = String(fields.scope ?? "").split(/[\n,;]+/).map((entry) => entry.trim()).filter(Boolean);
  if (scopeEntries.length > maxScopePaths) warnings.push(`Write scope lists ${scopeEntries.length} paths; a worker turn that would run over about 15 minutes should be split into smaller briefs.`);
  return { ok: errors.length === 0, errors, warnings, doneCommands, referencedFiles: referenced, missingFiles };
}

import path from "node:path";

// R17: every relative import in a shipped JavaScript file must resolve to a
// file that is itself shipped, or the installed package breaks at runtime.
const EXTENSIONS = [".mjs", ".js", ".cjs", ".json", ".node"];
const CODE_FILE = /\.(?:mjs|cjs|js)$/;
const PATTERNS = [
  /(?<![\w"'`.$])import\s+(?:[^'"\n;]*?\s+from\s+)?["'](\.{1,2}\/[^"']*|\.{1,2})["']/gm,
  /(?<![\w"'`.$])export\s+[^'"\n;]*?\s+from\s+["'](\.{1,2}\/[^"']*)["']/g,
  /(?<![\w"'`.$])import\(\s*["'](\.{1,2}\/[^"']*)["']\s*\)/g,
  /(?<![\w"'`.$])require\(\s*["'](\.{1,2}\/[^"']*)["']\s*\)/g
];

export function collectRelativeSpecifiers(text) {
  const found = new Set();
  for (const pattern of PATTERNS) {
    for (const match of String(text).matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

export function isShipped(rel, packageFiles) {
  const always = ["package.json"];
  const included = [...always, ...packageFiles.filter((entry) => !entry.startsWith("!"))];
  const excluded = packageFiles.filter((entry) => entry.startsWith("!")).map((entry) => entry.slice(1));
  const matches = (entry) => {
    const prefix = entry.replace(/\/\*\*$/, "").replace(/\/$/, "");
    return rel === prefix || rel.startsWith(`${prefix}/`);
  };
  return included.some(matches) && !excluded.some(matches);
}

function resolveRelative(fromFile, specifier, exists) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  if (base.startsWith("..")) return { outside: true };
  const candidates = [base, ...EXTENSIONS.map((ext) => `${base}${ext}`), ...EXTENSIONS.map((ext) => `${base}/index${ext}`)];
  const hit = candidates.find((candidate) => exists(candidate));
  return hit ? { resolved: hit } : { missing: true };
}

export function checkPackageClosure({ files, packageFiles, exists, read }) {
  const findings = [];
  for (const file of files) {
    if (!CODE_FILE.test(file) || !isShipped(file, packageFiles)) continue;
    for (const specifier of collectRelativeSpecifiers(read(file))) {
      const result = resolveRelative(file, specifier, exists);
      if (result.missing) findings.push({ file, specifier, reason: "does not resolve" });
      else if (result.outside || !isShipped(result.resolved, packageFiles)) findings.push({ file, specifier, reason: "resolves outside the shipped package" });
    }
  }
  return { findings };
}

// Line-level reading of a TOML file: enough to edit tables in place without a
// parser dependency, and aware of values that span lines.

const KEY = String.raw`(?:"[^"\n]*"|'[^'\n]*'|[A-Za-z0-9_-]+)`;
const ASSIGNMENT = new RegExp(String.raw`^\s*(${KEY}(?:\s*\.\s*${KEY})*)\s*=\s*(.*)$`, "s");

// A TOML table header, with an optional trailing comment. An array-of-tables
// header ([[x]]) gets a bracketed name so it never matches a managed table and
// is never folded into the table before it. A quoted part may hold brackets, as
// in [projects.'C:\\work\\[x]'].
const HEADER = /^\s*(\[\[?)\s*((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^[\]"'#])+?)\s*(\]\]?)\s*(?:#.*)?$/;
export function tableHeader(line) {
  const match = HEADER.exec(line);
  if (!match) return null;
  const isArray = match[1] === "[[";
  if (isArray !== (match[3] === "]]")) return null;
  // [mcp_servers."x"] and [mcp_servers.x] are the same table; treating them as
  // two would append a duplicate definition and break the file.
  const name = match[2].replace(/(["'])([A-Za-z0-9_-]+)\1/g, "$2");
  return { name: isArray ? `[[${name}]]` : name, isArray };
}

// Each line with whether it starts inside a multi-line string or array, and its
// table header when it is one.
export function scanLines(lines) {
  let open = "";
  let depth = 0;
  return lines.map((line) => {
    const continued = open !== "" || depth > 0;
    const header = continued ? null : tableHeader(line);
    if (header) return { line, continued, header };
    let at = 0;
    while (at < line.length) {
      if (open) {
        const end = closing(line, at, open);
        if (end < 0) break;
        open = "";
        at = end;
        continue;
      }
      const char = line[at];
      if (char === "#") break;
      if (char === '"' || char === "'") {
        const triple = char.repeat(3);
        if (line.startsWith(triple, at)) {
          open = triple;
          at += 3;
          continue;
        }
        const end = closing(line, at + 1, char);
        if (end < 0) break;
        at = end;
        continue;
      }
      if (char === "[" || char === "{") depth += 1;
      if (char === "]" || char === "}") depth = Math.max(0, depth - 1);
      at += 1;
    }
    return { line, continued, header };
  });
}

function closing(line, from, quote) {
  for (let at = from; at < line.length; at += 1) {
    if (quote[0] === '"' && line[at] === "\\") at += 1;
    else if (line.startsWith(quote, at)) return at + quote.length;
  }
  return -1;
}

// The assignments of one table body, each with every line it spans.
export function statements(lines) {
  const result = [];
  for (const { line, continued } of scanLines(lines)) {
    if (continued && result.length) {
      result[result.length - 1].text += `\n${line}`;
      continue;
    }
    result.push({ text: line });
  }
  return result.map(({ text }) => {
    const match = ASSIGNMENT.exec(text);
    return match ? { text, key: splitKey(match[1]).join("."), path: splitKey(match[1]), value: match[2] } : { text, key: null };
  });
}

function splitKey(key) {
  return key.match(new RegExp(KEY, "g")).map((part) => part.replace(/^(["'])(.*)\1$/, "$2"));
}

export function stringItems(value) {
  const items = [];
  for (const match of value.matchAll(/#[^\n]*|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)'/g)) {
    if (match[1] !== undefined || match[2] !== undefined) items.push(match[1] ?? match[2]);
  }
  return items;
}

// The text of an array assignment with string items added at its end, leaving
// what is already there as written; null when it holds no array.
export function withAddedItems(text, items) {
  let insertAt = -1;
  let last = "";
  let close = -1;
  for (const match of text.matchAll(/#[^\n]*|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|\S/g)) {
    if (match[0].startsWith("#")) continue;
    if (match[0] === "]") {
      close = match.index;
      break;
    }
    insertAt = match.index + match[0].length;
    last = match[0];
  }
  if (close < 0) return null;
  const comma = last === "," || last === "[" ? "" : ",";
  const space = last === "[" ? "" : " ";
  return `${text.slice(0, insertAt)}${comma}${space}${items.map((item) => JSON.stringify(item)).join(", ")}${text.slice(insertAt)}`;
}

// The text of an inline table assignment in which every name holds the given
// string: another string value is replaced, a missing name is added before the
// closing brace, and everything else stays as written.
export function withInlinePairs(text, names, value) {
  const missing = new Set(names);
  const start = text.indexOf("{") + 1;
  let result = text.slice(0, start);
  let from = start;
  let insertAt = start;
  let last = "{";
  const token = /#[^\n]*|("(?:[^"\\\n]|\\.)*"|'[^'\n]*'|[A-Za-z0-9_-]+)(\s*=\s*)("(?:[^"\\\n]|\\.)*"|'[^'\n]*')|\S/g;
  token.lastIndex = start;
  for (let match = token.exec(text); match; match = token.exec(text)) {
    if (match[0].startsWith("#")) continue;
    if (match[0] === "}") break;
    const name = match[1]?.replace(/^(["'])(.*)\1$/, "$2");
    if (missing.delete(name) && match[3].slice(1, -1) !== value) {
      const at = match.index + match[1].length + match[2].length;
      result += text.slice(from, at) + JSON.stringify(value);
      from = at + match[3].length;
    }
    insertAt = match.index + match[0].length;
    last = match[0];
  }
  if (missing.size === 0) return result + text.slice(from);
  const added = [...missing].map((name) => `${JSON.stringify(name)} = ${JSON.stringify(value)}`).join(", ");
  return `${result}${text.slice(from, insertAt)}${last === "{" || last === "," ? "" : ","} ${added}${text.slice(insertAt)}`;
}

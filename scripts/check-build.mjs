import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const oldSlug = ["excel", "cleaner"].join("-");
const forbidden = [
  "sw.js",
  "registerSW",
  "manifest.webmanifest",
  "serviceWorker",
  oldSlug,
  "\u2013",
  "\u2014",
];
const notices = "THIRD-PARTY-LICENSES.txt";

// An inline worker is itself a JavaScript string, so its escapes may be doubled.
function decode(text) {
  const pattern = /\\+(?:u\{0*([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2}))/gi;
  return text.replace(pattern, (token, point, long, short) => {
    const value = Number.parseInt(point ?? long ?? short, 16);
    return value <= 0x10ffff ? String.fromCodePoint(value) : token;
  });
}

// Match the paired Windows-1252 reversal entries and the exact binary decoder in xlsx 0.20.3.
const reversal = '"\u2013":"\x96","\u2014":"\x97"';
const alphabet = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ\u2018\u2019\u201c\u201d•\u2013\u2014˜™š›œžŸ";
const decoder = new RegExp(
  'new TextDecoder\\("latin1"\\)\\.decode\\([\\w$]+\\)\\.replace\\(/\\[' + alphabet + "\\]/g,",
  "g",
);

function checkCodePage(text, file) {
  const copies = text.split('.version="0.20.3"').length - 1;
  const tables = text.split(reversal);
  const decoders = text.match(decoder) ?? [];
  if (tables.length - 1 !== copies || decoders.length !== copies) {
    throw Error(file + " contains unexpected SheetJS code page data");
  }
  return tables.join("").replace(decoder, "");
}

function checkEntry(html, files) {
  const active = html.replace(/<!--[^]*?-->/g, "");
  const tags = active.match(/<meta\b[^>]*>/gi) ?? [];
  const csp = tags.find((tag) => /http-equiv=["']Content-Security-Policy["']/i.test(tag));
  if (!csp || !/content=["'][^>]*default-src/i.test(csp)) throw Error("Missing CSP");
  const scripts = active.match(/<script\b[^>]*>/gi) ?? [];
  const usable = scripts.some((tag) => {
    const src = /[ \t\r\n]src=["'](?:\.\/)?(assets\/[^/"'<>]+\.js)["']/i.exec(tag)?.[1];
    return src && /[^\p{White_Space}\ufeff]/u.test(files.get(src) ?? "");
  });
  if (!usable) throw Error("Missing JavaScript in assets");
}

export function checkBuild(files, expectedNotices) {
  const html = files.get("index.html");
  if (!html) throw Error("Missing index.html");
  checkEntry(html, files);
  if (!expectedNotices || files.get(notices) !== expectedNotices) {
    throw Error("Missing or stale " + notices);
  }
  for (const [file, raw] of files) {
    const decoded = decode(raw);
    const contents = file.endsWith(".js") ? checkCodePage(decoded, file) : decoded;
    for (const token of forbidden) {
      if (file.includes(token) || contents.includes(token)) {
        throw Error(file + " contains " + token);
      }
    }
  }
}

function* files(directory, prefix = "") {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = prefix + entry.name;
    if (entry.isDirectory()) yield* files(path, name + "/");
    else if (entry.isFile()) yield [name, readFileSync(path, "utf8")];
  }
}

export function checkSlug(root) {
  const excluded = new Set([
    "node_modules",
    "dist",
    "coverage",
    "acceptance",
    "acceptance-out",
    "test-results",
    "playwright-report",
    "vendor",
    ".git",
    ".codex-run",
    ".ruff_cache",
  ]);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const path = join(root, entry.name);
    const sources = entry.isDirectory()
      ? files(path, entry.name + "/")
      : [[entry.name, readFileSync(path, "utf8")]];
    for (const [file, contents] of sources) {
      if (file.includes(oldSlug) || contents.includes(oldSlug)) {
        throw Error("Obsolete slug in " + file);
      }
    }
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  checkSlug(process.cwd());
  checkBuild(new Map(files("dist")), readFileSync(notices, "utf8"));
  console.log("Distribution verified");
}

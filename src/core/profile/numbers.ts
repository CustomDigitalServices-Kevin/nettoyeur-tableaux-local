import type { Culture, Grid, Language } from "../model";
import { trimEdges } from "../rules/text";

const valid = {
  "fr-FR": /^-?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:,\d+)?$/u,
  "en-US": /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/u,
};

export function hasFraction(text: string, locale: Culture) {
  const point = text.indexOf(locale === "fr-FR" ? "," : ".");
  return point >= 0 && valid[locale].test(text) && /[1-9]/u.test(text.slice(point + 1));
}

export function hasLeadingZeros(text: string, locale: Culture) {
  if (!/^-?0/u.test(text) || !valid[locale].test(text)) return false;
  const digits =
    locale === "fr-FR" ? text.replace(/[ \u00a0\u202f]/gu, "") : text.replace(/,/gu, "");
  return /^-?0\d/u.test(digits);
}

// Compare the signed significant digits and their decimal scale, even when
// JavaScript writes the shortest round-trip representation in exponent form.
function decimalKey(text: string) {
  const [mantissa = "", exponent = "0"] = text.split("e");
  const negative = mantissa.startsWith("-");
  const [whole = "", fraction = ""] = mantissa.slice(negative ? 1 : 0).split(".");
  const digits = (whole + fraction).replace(/^0+/u, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  const scale = Number(exponent) - fraction.length + digits.length - end;
  return (negative ? "-" : "") + digits.slice(0, end) + "e" + String(scale);
}

export function parseNumber(text: string, locale: Culture): number | "precision" | null {
  if (!valid[locale].test(text)) return null;
  const normalized =
    locale === "fr-FR"
      ? text.replace(/[ \u00a0\u202f]/gu, "").replace(",", ".")
      : text.replace(/,/gu, "");
  const value = Number(normalized);
  if (!Number.isFinite(value)) return "precision";
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    const [whole = "", fraction = ""] = normalized.split(".");
    if (/[1-9]/u.test(fraction) || BigInt(whole) !== BigInt(value)) return "precision";
  }
  const shortest = String(value);
  if (shortest === normalized || decimalKey(shortest) === decimalKey(normalized)) return value;
  return "precision";
}

export function numberValue(text: string, locale: Culture) {
  const value = parseNumber(text, locale);
  return typeof value === "number" ? value : null;
}

function vote(input: string) {
  const text = trimEdges(input);
  const fr = valid["fr-FR"].test(text);
  const en = valid["en-US"].test(text);
  if (fr !== en) return fr ? 1 : -1;
  const parts = /^(\d\d?)\/(\d\d?)\/\d{4}$/u.exec(text);
  if (parts) {
    if (Number(parts[1]) > 12 && Number(parts[2]) <= 12) return 1;
    if (Number(parts[2]) > 12 && Number(parts[1]) <= 12) return -1;
  }
  return 0;
}

export function detectCulture(grid: Grid, language: Language): Culture {
  let french = 0;
  let english = 0;
  for (const row of grid.rows.slice(0, 200)) {
    for (const cell of row.cells) {
      if (cell?.t !== "s") continue;
      const signal = vote(cell.v);
      if (signal > 0) french++;
      if (signal < 0) english++;
    }
  }
  if (french > english * 2) return "fr-FR";
  if (english > french * 2) return "en-US";
  return language === "fr" ? "fr-FR" : "en-US";
}

import type { Counters, Rules } from "../model";

export const characters = {
  Invisible: [0x200b, 0x2060, 0xfeff, 0xad],
  Blanks: [
    32, 9, 10, 11, 12, 13, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005,
    0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0x200c, 0x200d,
  ],
};
const blanks = new Set(characters.Blanks);
const invisible = new RegExp("[" + String.fromCodePoint(...characters.Invisible) + "]", "gu");

export function trimEdges(input: string) {
  const text = input.replace(invisible, "");
  let start = 0;
  let end = text.length;
  while (start < end && blanks.has(text.charCodeAt(start))) start++;
  while (end > start && blanks.has(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

export function collapse(text: string) {
  return text.replace(/[ \u00a0\u202f]{2,}/gu, " ");
}

export function cleanText(input: string, rules: Rules, counters: Counters) {
  const edges = rules.trimEdges ? trimEdges(input) : input;
  const lines = rules.replaceInnerLineBreaks ? edges.replace(/\r\n?|\n/gu, " ") : edges;
  const result = rules.collapseInnerSpaces ? collapse(lines) : lines;
  if (edges !== input) counters.cellsTrimmed++;
  if (lines !== edges) counters.lineBreaksReplaced++;
  if (result !== lines) counters.cellsCollapsed++;
  return result;
}

export function words(name: string) {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\d]+/u);
}

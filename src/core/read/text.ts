import { limits } from "../limits";
import { CleanerError } from "../model";
import type { Book, Cell, Encoding, ReadOptions, Row, Separator } from "../model";

const separators: Separator[] = [";", ",", "\t", "|"];

function bomEncoding([first, second, third]: Uint8Array): Encoding | undefined {
  if (first === 0xff && second === 0xfe) return "utf-16le";
  if (first === 0xfe && second === 0xff) return "utf-16be";
  if (first === 0xef && second === 0xbb && third === 0xbf) return "utf-8";
  return undefined;
}

function suggestUtf16(bytes: Uint8Array) {
  let even = 0;
  let odd = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0) continue;
    if (i % 2) odd++;
    else even++;
  }
  const dominant = Math.max(odd, even);
  if (dominant >= 2 && dominant > bytes.length / 8 && dominant >= 4 * Math.min(odd, even)) {
    throw new CleanerError("encoding", [odd > even ? "utf-16le" : "utf-16be"]);
  }
}

function invalidUtf8Line(bytes: Uint8Array) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let line = 1;
  let start = 0;
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 10 && bytes[i] !== 13) continue;
    try {
      decoder.decode(bytes.subarray(start, i));
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return line;
    }
    if (bytes[i] === 13 && bytes[i + 1] === 10) i++;
    start = i + 1;
    line++;
  }
  return undefined;
}

function ansi(bytes: Uint8Array, fallback: boolean) {
  const invalidLine = invalidUtf8Line(bytes);
  return {
    text: new TextDecoder("windows-1252").decode(bytes),
    encoding: "windows-1252" as const,
    bom: false,
    fallback,
    ...(invalidLine ? { invalidLine } : {}),
  };
}

function decode(data: ArrayBuffer, forced?: Encoding) {
  const bytes = new Uint8Array(data);
  const signature = bomEncoding(bytes);
  if (!forced && !signature) suggestUtf16(bytes);
  const encoding = forced ?? signature ?? "utf-8";
  if (encoding === "windows-1252") return ansi(bytes, false);
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data);
    return { text, encoding, bom: signature === encoding, fallback: false };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    if (forced || signature) throw new CleanerError("encoding");
    return ansi(bytes, true);
  }
}

function malformed(text: string, index: number, skipped: number): never {
  let line = skipped + 1;
  let start = 0;
  for (let i = 0; i < index; i++) {
    if (text[i] !== "\r" && text[i] !== "\n") continue;
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    start = i + 1;
    line++;
  }
  if (text[index] === "\0") {
    throw new CleanerError("corrupt", [String(line), String(index - start + 1), "nul"]);
  }
  const excerpt = text.slice(Math.max(start, index - 60), index + 60).split(/[\r\n]/)[0] ?? "";
  throw new CleanerError("corrupt", [String(line), excerpt]);
}

// Prefer separators present on many records with a consistent field count.
// This keeps decimal commas and quoted separators from dominating the vote.
function score(text: string, separator: Separator) {
  let quoted = false;
  let count = 0;
  let records = 0;
  let present = 0;
  let mode = 0;
  const frequencies = new Map<number, number>();
  for (let i = 0; i <= text.length && records < 50; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === separator) count++;
    if (ch === "\n" || ch === "\r" || i === text.length) {
      if (count) {
        const frequency = (frequencies.get(count) ?? 0) + 1;
        frequencies.set(count, frequency);
        mode = Math.max(mode, frequency);
        present++;
      }
      records++;
      count = 0;
      if (ch === "\r" && text[i + 1] === "\n") i++;
    }
  }
  return mode * 2 + present;
}

// On a tie the comma comes last: it is the separator most often found inside values
// (decimal commas), while a semicolon, a tab or a pipe rarely is.
const preference: Separator[] = [";", "\t", "|", ","];

function guess(text: string) {
  const sample = text.slice(0, 65536);
  return preference.reduce((best, candidate) =>
    score(sample, candidate) > score(sample, best) ? candidate : best,
  );
}

function field(
  text: string,
  start: number,
  separator: Separator,
  skipped: number,
): [string, number] {
  const quoted = text[start] === '"';
  let i = quoted ? start + 1 : start;
  while (i < text.length) {
    const ch = text[i];
    if (quoted && ch === '"') {
      if (text[i + 1] !== '"') return [text.slice(start + 1, i).replaceAll('""', '"'), i + 1];
      i++;
    } else if (!quoted && (ch === separator || ch === "\n" || ch === "\r")) {
      break;
    }
    i++;
  }
  if (quoted) malformed(text, start, skipped);
  return [text.slice(start, i), i];
}

function parse(text: string, separator: Separator, skipped: number) {
  const rows: Row[] = [];
  let width = 0;
  let i = 0;
  while (i < text.length) {
    const blank = text[i] === "\n" || text[i] === "\r";
    const cells: Cell[] = [];
    for (;;) {
      const [value, end] = field(text, i, separator, skipped);
      cells.push(value ? { t: "s", v: value } : null);
      if (cells.length > limits.columns) {
        throw new CleanerError("dimensions", [String(cells.length), String(rows.length + 1)]);
      }
      i = end + 1;
      if (text[end] === separator) continue;
      if (text[end] === "\r" && text[i] === "\n") i++;
      if (end < text.length && text[end] !== "\r" && text[end] !== "\n") {
        malformed(text, end, skipped);
      }
      break;
    }
    width = Math.max(width, cells.length);
    const row: Row = { cells, sourceRow: rows.length + skipped + 1 };
    if (!blank) row.fields = cells.length;
    rows.push(row);
    if (width * rows.length > limits.cells) {
      throw new CleanerError("cells", [String(width * rows.length)]);
    }
    if (rows.length > limits.rows) {
      throw new CleanerError("dimensions", [String(width), String(rows.length)]);
    }
  }
  if (!rows.some((row) => row.cells.some(Boolean))) throw new CleanerError("empty");
  for (const { cells } of rows) while (cells.length < width) cells.push(null);
  return { rows, width };
}

function readRecords(content: string, skipped: number, explicit?: Separator) {
  const preferred = explicit ?? guess(content);
  try {
    return { ...parse(content, preferred, skipped), separator: preferred };
  } catch (error) {
    if (explicit || !(error instanceof CleanerError) || error.code !== "corrupt") throw error;
    for (const candidate of preference) {
      if (candidate === preferred || !content.includes(candidate)) continue;
      try {
        const table = parse(content, candidate, skipped);
        if (table.width > 1) return { ...table, separator: candidate };
      } catch (retry) {
        if (!(retry instanceof CleanerError) || retry.code !== "corrupt") throw retry;
      }
    }
    throw error;
  }
}

export function readText(data: ArrayBuffer, options: ReadOptions): Book {
  const { text, ...metadata } = decode(data, options.encoding);
  const nul = text.indexOf("\0");
  if (nul >= 0) malformed(text, nul, 0);
  const marker = /^sep=([;,\t|])(?:\r\n|\n|\r|$)/i.exec(text);
  const skippedLines = marker ? 1 : 0;
  const content = text.slice(marker?.[0].length ?? 0);
  const explicit = options.separator ?? separators.find((s) => s === marker?.[1]);
  const table = readRecords(content, skippedLines, explicit);
  return {
    sheets: [],
    grid: () => ({
      ...table,
      ...metadata,
      skippedLines,
      sheet: null,
      date1904: false,
      formulas: [],
      missingFormulas: [],
    }),
  };
}

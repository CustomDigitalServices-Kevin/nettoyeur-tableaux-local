import * as XLSX from "xlsx";
import { limits } from "../limits";
import { CleanerError } from "../model";

const decoder = new TextDecoder();

// Validate the whole relation table: SheetJS falls back to positional sheet
// names for every sheet if even one of the relationship identifiers is absent.
// SheetJS only reads unprefixed <Relationship> tags, so a prefixed one counts as absent.
// Attributes are split as XML does, so text inside a quoted value (a sheet name) is never
// read as another attribute.
function attribute(tag: string, name: string) {
  const pattern = /([\w:.-]+)[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')/g;
  for (const [, key = "", double, single] of tag.matchAll(pattern)) {
    if (key === name || key.endsWith(":" + name)) return double ?? single;
  }
  return undefined;
}

export function worksheetFiles(entries: Map<string, Uint8Array>, names: string[]) {
  const workbook = decoder.decode(entries.get("xl/workbook.xml"));
  const rels = decoder.decode(entries.get("xl/_rels/workbook.xml.rels"));
  const sheets = workbook.match(/<(?:\w+:)?sheet\b[^<>]*>/g);
  const links = new Map<string, string>();
  for (const tag of rels.match(/<Relationship\b[^<>]*>/g) ?? []) {
    const id = attribute(tag, "Id");
    const target = attribute(tag, "Target");
    if (id && target) links.set(id, target.startsWith("/") ? target.slice(1) : "xl/" + target);
  }
  const files = new Map<string, Uint8Array>();
  names.forEach((name, index) => {
    const tag = sheets?.[index] ?? "";
    const id = attribute(tag, "id");
    const path = id && links.get(id);
    const file = path && entries.get(path);
    if (!file || names.length !== sheets?.length) {
      throw new CleanerError("corrupt", [name, "relation", "xlsx"]);
    }
    files.set(name, file);
  });
  return files;
}

function checkCount(count: number) {
  if (count > limits.cells) throw new CleanerError("cells", [String(count)]);
}

function bounds({ r, c }: XLSX.CellAddress) {
  if (c < 0 || r < 0 || c >= limits.columns || r >= limits.rows) {
    throw new CleanerError("dimensions", [String(c + 1), String(r + 1)]);
  }
}

function rangeOf(tag: string) {
  const ref = /\bref[ \t\r\n]*=[ \t\r\n]*["']([^"']+)/.exec(tag)?.[1];
  if (!ref || !/^[A-Z]+\d+(?::[A-Z]+\d+)?$/.test(ref)) throw new CleanerError("corrupt");
  const { s, e } = XLSX.utils.decode_range(ref);
  bounds(s);
  bounds(e);
  if (e.r < s.r || e.c < s.c) throw new CleanerError("corrupt");
  return { s, e };
}

function area({ s, e }: XLSX.Range) {
  return (e.c - s.c + 1) * (e.r - s.r + 1);
}

class Scan {
  row = -1;
  column = -1;
  count = 0;
  expected = 0;
  cellsOutside = 0;
  actual?: XLSX.Range;
  declared?: XLSX.Range;
  missing = new Set<string>();
  errors = new Map<string, string>();
  strings = new Map<string, string>();
  empty = new Set<string>();

  trackCell(tag: string) {
    const ref = /\br[ \t\r\n]*=[ \t\r\n]*["']([A-Z]+[0-9]+)/.exec(tag)?.[1];
    const address = ref ? XLSX.utils.decode_cell(ref) : { r: this.row, c: this.column + 1 };
    this.column = address.c;
    checkCount(++this.count);
    bounds(address);
    const type = /\bt[ \t\r\n]*=[ \t\r\n]*["']([^"']+)/.exec(tag)?.[1];
    return {
      address,
      ref: ref ?? XLSX.utils.encode_cell(address),
      type,
      formula: false,
      value: false,
      blank: false,
    };
  }

  finish(cell: ReturnType<Scan["trackCell"]>) {
    const { address, ref, type, value, formula } = cell;
    if (type === "z" || (!value && !formula) || (cell.blank && !value)) {
      if (type && type !== "n") this.empty.add(ref);
      return;
    }
    this.actual ??= { s: { ...address }, e: { ...address } };
    const { s, e } = this.actual;
    s.r = Math.min(s.r, address.r);
    e.r = Math.max(e.r, address.r);
    s.c = Math.min(s.c, address.c);
    e.c = Math.max(e.c, address.c);
    if (this.declared) {
      const { s, e } = this.declared;
      const { r, c } = address;
      if (r < s.r || r > e.r || c < s.c || c > e.c) {
        this.cellsOutside++;
        return;
      }
    }
    if (value) this.expected++;
    else this.missing.add(ref);
  }

  range() {
    if (!this.actual) return undefined;
    // A multi-cell dimension fixes the origin and columns, and caps the last data row.
    const { s, e } = this.declared ?? this.actual;
    const range = { s, e: { c: e.c, r: Math.min(e.r, this.actual.e.r) } };
    checkCount(area(range));
    return range;
  }

  warning() {
    if (!this.declared || !this.actual || !this.cellsOutside) return undefined;
    return {
      declaredRange: XLSX.utils.encode_range(this.declared),
      cellsRange: XLSX.utils.encode_range(this.actual),
      cellsOutside: this.cellsOutside,
    };
  }
}

// Walk original UTF-8 bytes, decoding attributes and selected cached values only.
function* tags(xml: Uint8Array) {
  let index = 0;
  while (index < xml.length) {
    const start = xml.indexOf(60, index);
    if (start === -1) return;
    const end = xml.indexOf(62, start + 1);
    if (end === -1) throw new CleanerError("corrupt");
    index = end + 1;
    const closing = xml[start + 1] === 47;
    const head = start + (closing ? 2 : 1);
    let pos = head;
    let nameStart = head;
    while (pos < end && (xml[pos] ?? 0) > 32 && xml[pos] !== 47) {
      if (xml[pos] === 58) nameStart = pos + 1;
      pos++;
    }
    const name = decoder.decode(xml.subarray(nameStart, pos));
    if (closing && name !== "c") continue;
    const attrs = name === "c" || name === "row" || name === "dimension" || name === "hyperlink";
    const tag = attrs ? decoder.decode(xml.subarray(pos, end)) : "";
    yield { name, tag, closing, self: xml[end - 1] === 47, index };
  }
}

const entities = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["apos", "'"],
  ["quot", '"'],
]);

// Apply one XML decode and one spreadsheet escape decode, without recursively
// interpreting entities or escapes created by either substitution.
function cachedText(text: string) {
  const xml = text.replace(/&(amp|lt|gt|apos|quot|#x[\da-fA-F]+|#\d+);/g, (_, key: string) => {
    const entity = entities.get(key);
    if (entity) return entity;
    const value = key[1] === "x" ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    if (value > 0x10ffff) throw new CleanerError("corrupt");
    return String.fromCodePoint(value);
  });
  return xml.replace(/_x([\da-f]{4})_/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

export function scanWorksheet(xml: Uint8Array) {
  const scan = new Scan();
  let cell: ReturnType<Scan["trackCell"]> | undefined;
  for (const { name, tag, closing, self, index } of tags(xml)) {
    if (name === "dimension") {
      const range = rangeOf(tag);
      if (area(range) > 1) scan.declared = range;
    } else if (name === "hyperlink") {
      scan.count += area(rangeOf(tag));
      checkCount(scan.count);
    } else if (name === "row") {
      const row = /\br[ \t\r\n]*=[ \t\r\n]*["']([0-9]+)/.exec(tag)?.[1];
      scan.row = row ? Number(row) - 1 : scan.row + 1;
      scan.column = -1;
    } else if (name === "c" && closing) {
      if (!cell) throw new CleanerError("corrupt");
      scan.finish(cell);
      cell = undefined;
    } else if (name === "c") {
      if (cell) throw new CleanerError("corrupt");
      cell = scan.trackCell(tag);
      if (self) {
        scan.finish(cell);
        cell = undefined;
      }
    } else if (cell && name === "f") {
      cell.formula = true;
    } else if (cell && name === "is") {
      cell.value = true;
    } else if (cell && name === "v" && self) {
      cell.blank = cell.type === "str";
    } else if (cell && name === "v") {
      const end = xml.indexOf(60, index);
      // Markup inside <v> (CDATA) would cut the value at its first part: Excel never writes it.
      if (end >= 0 && xml[end + 1] !== 47) throw new CleanerError("unsupported");
      cell.value = end > index;
      // Excel caches a formula that returns "" as an empty string result, not a missing one.
      cell.blank = !cell.value && cell.type === "str";
      if (!cell.value || (cell.type !== "e" && cell.type !== "str")) continue;
      const text = cachedText(decoder.decode(xml.subarray(index, end)));
      if (cell.type === "e") scan.errors.set(cell.ref, text);
      else scan.strings.set(cell.ref, text);
    }
  }
  if (cell) throw new CleanerError("corrupt");
  const { missing, errors, strings, empty, expected } = scan;
  const range = scan.range();
  return { range, warning: scan.warning(), missing, errors, strings, empty, expected };
}

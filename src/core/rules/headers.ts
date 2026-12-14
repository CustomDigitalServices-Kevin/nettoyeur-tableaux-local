import { nativeCell } from "../dates/serial";
import type { Cell, Counters, Culture, Decisions, Grid, Header, Settings } from "../model";
import { collapse, trimEdges } from "./text";

export function detectHeader(grid: Grid): number | null {
  const populated = grid.rows.filter((row) => row.cells.some((c) => c && c.v !== ""));
  for (const [index, row] of populated.entries()) {
    const next = populated[index + 1];
    if (!next) break;
    const values = row.cells.filter((c) => c && c.v !== "");
    if (values.length < 2 && next.cells.filter((c) => c && c.v !== "").length > 1) continue;
    if (values.filter((c) => c?.t === "s").length > values.length / 2) return row.sourceRow;
  }
  return populated.length > 1 ? (populated[0]?.sourceRow ?? null) : null;
}

function original(cell: Cell, grid: Grid): Header {
  const value = nativeCell(cell, grid.date1904);
  if (!value) return grid.encoding ? "" : null;
  if (value.t !== "d") return value.v;
  if (!value.v.includes("T")) return { $date: value.v };
  return { $datetime: value.v.length === 16 ? value.v + ":00" : value.v.slice(0, 19) };
}

function localized(value: Header, locale: Culture) {
  if (value === null) return "";
  if (typeof value === "number") {
    return value.toString().replace(".", locale === "fr-FR" ? "," : ".");
  }
  if (typeof value !== "object") return String(value);
  const iso = "$date" in value ? value.$date : value.$datetime;
  const year = iso.slice(0, 4);
  const month = iso.slice(5, 7);
  const day = iso.slice(8, 10);
  const time = iso.slice(11);
  if (locale === "fr-FR") return [day, month, year].join("/") + (time ? " " + time : "");
  const date = [Number(month), Number(day), year].join("/");
  if (!time) return date;
  const hour = Number(time.slice(0, 2));
  return date + " " + String(hour % 12 || 12) + time.slice(2) + (hour >= 12 ? " PM" : " AM");
}

export function unique(names: string[]) {
  const taken = new Set<string>();
  let count = 0;
  return names.map((base) => {
    let candidate = base;
    while (taken.has(candidate)) candidate = base + "_" + String(++count);
    taken.add(candidate);
    return candidate;
  });
}

function columnNames(header: Header[], width: number, settings: Settings, counters: Counters) {
  const base = header.map((value) => localized(value, settings.dataLocale));
  const names = (harmonize: boolean) =>
    unique(
      Array.from({ length: width }, (_, index) => {
        const label = base[index] ?? "";
        return (harmonize ? collapse(trimEdges(label)) : label) || "Column" + String(index + 1);
      }),
    );
  const raw = names(false);
  if (!settings.rules.harmonizeHeaders) return raw;
  const cleaned = names(true);
  counters.headersRenamed = cleaned.filter((label, index) => label !== raw[index]).length;
  return cleaned;
}

const codePages = { "utf-8": 65001, "windows-1252": 1252, "utf-16le": 1200, "utf-16be": 1201 };

export function decisions(grid: Grid, settings: Settings, counters: Counters): Decisions {
  const { headerRow, rules } = settings;
  const offset = grid.rows.findIndex((r) => r.sourceRow === headerRow);
  const row = grid.rows[offset];
  const header = row
    ? Array.from({ length: grid.width }, (_, i) => original(row.cells[i] ?? null, grid))
    : [];
  return {
    Source: grid.encoding ? "csv" : "xlsx",
    Sheet: grid.sheet,
    Delimiter: grid.separator ?? null,
    Encoding: grid.encoding ? codePages[grid.encoding] : null,
    FieldCount: grid.encoding ? grid.width : null,
    RowsBeforeHeader: Math.max(0, offset) + (grid.skippedLines ?? 0),
    OriginalHeader: header,
    ColumnNames: columnNames(header, grid.width, settings, counters),
    TrimEdges: rules.trimEdges,
    ReplaceLineBreaks: rules.replaceInnerLineBreaks,
    CollapseSpaces: rules.collapseInnerSpaces,
    Codes: [],
    RemoveEmptyRows: rules.removeEmptyRows,
    EmptyColumns: [],
    RemoveDuplicates: rules.removeDuplicates,
    Culture: settings.dataLocale,
    Numbers: [],
    Dates: [],
    Types: [],
  };
}

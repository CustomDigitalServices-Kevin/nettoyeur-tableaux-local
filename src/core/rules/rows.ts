import { nativeCell } from "../dates/serial";
import { dateMask } from "../display";
import type { Cell, Grid, Result, Row, Settings } from "../model";
import { comparisonMask } from "./codes";
import { cleanText, words } from "./text";

function normalize(cell: Cell, grid: Grid, result: Result, settings: Settings): Cell {
  if (cell?.t === "e") return { t: "s", v: cell.v };
  if (cell?.t === "s") {
    const v = cleanText(cell.v, settings.rules, result.counters);
    return v ? { t: "s", v } : null;
  }
  return nativeCell(cell, grid.date1904);
}

export function prepare(grid: Grid, result: Result, settings: Settings) {
  const header = grid.rows.find((row) => row.sourceRow === settings.headerRow);
  const expectedFields = header?.fields ?? grid.rows[0]?.fields;
  const rows: Row[] = [];
  for (const row of grid.rows) {
    const { sourceRow, fields } = row;
    if (header && sourceRow <= header.sourceRow) continue;
    const cells = row.cells.map((cell, i) => {
      const value = normalize(cell, grid, result, settings);
      const column = result.decisions.ColumnNames[i] ?? "";
      if (settings.choices.locks?.[column] !== "text") return value;
      if (value?.t === "n" && value.z === "dd/mm/yyyy" && value.v === 60 && !grid.date1904) {
        return { t: "d", v: "1900-02-29", z: "m/d/yy" } as const;
      }
      if (value?.t === "d") {
        const serial = cell?.t === "n" ? cell.v : undefined;
        return { ...value, z: dateMask(value.v, cell?.z, settings.dataLocale, serial) };
      }
      return value;
    });
    const first = cells.find((c) => c?.t === "s");
    if (row.hidden) result.flags.push({ column: null, flag: "hiddenRow", sourceRow });
    if (first?.t === "s" && words(first.v).filter(Boolean)[0] === "total") {
      result.flags.push({ column: null, flag: "probableTotalRow", sourceRow });
    }
    if (expectedFields && fields !== undefined && fields !== expectedFields) {
      const confirmed = settings.choices.irregularRowsConfirmed ?? false;
      result.flags.push({
        column: null,
        flag: "irregularRow",
        sourceRow,
        fields,
        expectedFields,
        confirmed,
      });
    }
    rows.push({ sourceRow, cells });
  }
  return rows;
}

function key(cells: Cell[], formatted: Set<number>) {
  return JSON.stringify(
    cells.map((c, i) => {
      if (!c) return null;
      const mask = comparisonMask(c, formatted.has(i));
      if (c.t === "d" && c.fraction !== undefined) return [c.t, c.v, mask, c.fraction];
      return mask ? [c.t, c.v, mask] : [c.t, c.v];
    }),
  );
}

function distinct(rows: Row[], grid: Grid, result: Result, formatted: Set<number>) {
  const seen = new Map<string, number>();
  const first = grid.rows[0]?.sourceRow ?? 1;
  const raw = (n: number) => key(grid.rows[n - first]?.cells ?? [], formatted);
  return rows.filter(({ sourceRow, cells }) => {
    const id = key(cells, formatted);
    const duplicateOf = seen.get(id);
    if (duplicateOf === undefined) {
      seen.set(id, sourceRow);
      return true;
    }
    result.counters.duplicatesFound++;
    if (raw(sourceRow) !== raw(duplicateOf)) result.counters.duplicatesCreatedByCleaning++;
    if (!result.decisions.RemoveDuplicates) return true;
    result.counters.duplicatesRemoved++;
    result.removedRows.push({ sourceRow, reason: "duplicate", duplicateOf });
    return false;
  });
}

export function prune(
  rows: Row[],
  grid: Grid,
  result: Result,
  settings: Settings,
  formatted: Set<number>,
) {
  const { decisions, counters } = result;
  const nonEmpty = rows.filter(({ cells, sourceRow }) => {
    if (!decisions.RemoveEmptyRows || cells.some(Boolean)) return true;
    counters.emptyRowsRemoved++;
    result.removedRows.push({ sourceRow, reason: "emptyRow" });
    return false;
  });
  const retained: number[] = [];
  decisions.ColumnNames.forEach((name, i) => {
    if (nonEmpty.some((r) => r.cells[i])) retained.push(i);
    else {
      result.profile[name] = { kind: "empty" };
      if (settings.rules.removeEmptyColumns) decisions.EmptyColumns.push(name);
      else retained.push(i);
    }
  });
  counters.emptyColumnsRemoved = decisions.EmptyColumns.length;
  const data = distinct(nonEmpty, grid, result, formatted);
  result.profileRows = data.length;
  return { data, retained };
}

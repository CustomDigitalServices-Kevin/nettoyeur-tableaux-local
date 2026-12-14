import * as XLSX from "xlsx";
import { limits } from "../limits";
import { CleanerError, type Book, type Cell, type Grid, type Row } from "../model";
import { inspectArchive } from "./archive";
import { scanWorksheet, worksheetFiles } from "./worksheet";

function value(cell: XLSX.CellObject, ref: string, cache: Cache): Cell {
  const format = cell.z === undefined ? {} : { z: String(cell.z).slice(0, 255) };
  if (cell.t === "e") {
    const error = cache.errors.get(ref);
    if (!error) throw new CleanerError("corrupt");
    return { t: "e", v: error, ...format };
  }
  if (typeof cell.v === "number") return { t: "n", v: cell.v, ...format };
  if (typeof cell.v === "boolean") return { t: "b", v: cell.v, ...format };
  const text = cache.strings.get(ref) ?? cell.v;
  if (typeof text === "string" && text) return { t: "s", v: text, ...format };
  return null;
}

type Cache = ReturnType<typeof scanWorksheet>;

function readGrid(book: XLSX.WorkBook, name: string, cache: Cache): Grid {
  const ws = book.Sheets[name];
  const data = ws?.["!data"];
  const empty = book.SheetNames.length > 1 ? "sheet" : "empty";
  if (!ws || !data) throw new CleanerError("corrupt", [name, "sheet", "xlsx"]);
  if (!cache.range) throw new CleanerError(empty);
  const { s, e } = cache.range;
  const rows: Row[] = [];
  const formulas: string[] = [];
  const named = cache.missing.size || cache.empty.size || cache.strings.size;
  let actual = 0;
  for (let r = s.r; r <= e.r; r++) {
    const cells: Cell[] = [];
    for (let c = s.c; c <= e.c; c++) {
      const cell = data[r]?.[c];
      if (!cell || (cell.t === "z" && !cell.f)) {
        cells.push(null);
        continue;
      }
      const ref = named || cell.f || cell.t === "e" ? XLSX.utils.encode_cell({ r, c }) : "";
      if (cell.f) formulas.push(ref);
      if (cache.missing.has(ref) || cache.empty.has(ref) || cell.v == null) {
        cells.push(null);
        continue;
      }
      actual++;
      cells.push(value(cell, ref, cache));
    }
    const row: Row = { sourceRow: r + 1, cells };
    if (ws["!rows"]?.[r]?.hidden) row.hidden = true;
    rows.push(row);
  }
  if (actual !== cache.expected) {
    const counts = String(cache.expected) + " / " + String(actual);
    throw new CleanerError("corrupt", [name, counts, "xlsx"]);
  }
  if (!cache.missing.size && !rows.some((row) => row.cells.some(Boolean))) {
    throw new CleanerError(empty);
  }
  return {
    sheet: name,
    firstColumn: s.c,
    rows,
    width: e.c - s.c + 1,
    formulas,
    missingFormulas: [...cache.missing],
    date1904: book.Workbook?.WBProps?.date1904 ?? false,
    ...(cache.warning ? { outsideDimension: cache.warning } : {}),
  };
}

function parse(data: ArrayBuffer, options: XLSX.ParsingOptions) {
  try {
    return XLSX.read(data, { type: "array", ...options });
  } catch (error) {
    if (error instanceof RangeError || /memory|allocation/i.test(String(error))) {
      throw new CleanerError("memory", [], error);
    }
    if (error instanceof TypeError || error instanceof ReferenceError) {
      throw new CleanerError("internal", [], error);
    }
    throw new CleanerError("corrupt", [], error);
  }
}

export async function readWorkbook(data: ArrayBuffer): Promise<Book> {
  const entries = await inspectArchive(data);
  const sheets = parse(data, { bookSheets: true }).SheetNames;
  if (!sheets.length) throw new CleanerError("empty");
  const files = worksheetFiles(entries, sheets);
  return {
    sheets,
    grid(sheet = sheets.length === 1 ? sheets[0] : undefined) {
      const xml = sheet && files.get(sheet);
      if (!sheet || !xml) throw new CleanerError("sheet");
      const cache = scanWorksheet(xml);
      const book = parse(data, {
        sheets: sheet,
        sheetRows: limits.rows,
        cellNF: true,
        cellStyles: true,
        cellDates: false,
        dense: true,
        cellText: false,
        cellHTML: false,
      });
      return readGrid(book, sheet, cache);
    },
  };
}

import * as XLSX from "xlsx";
import { CleanerError, type Cell, type ExportContext, type Language, type Result } from "../model";
import { limits } from "../limits";
import { dateToSerial } from "../dates/serial";
import { journal } from "./log";

export { truncatedLog } from "./log";

const date = "m/d/yy";
const dateTime = "m/d/yy h:mm";

type Field = string | number | XLSX.CellObject | null;
type Address = (row: number, column: number) => XLSX.CellAddress;
interface State {
  long: string[];
  escaped: string[];
  formats: Map<string, string>;
}

function value(cell: Cell, column: string): Field {
  if (!cell) return null;
  if (cell.t === "d") {
    const v =
      cell.fraction === undefined
        ? dateToSerial(cell.v)
        : dateToSerial(cell.v.slice(0, 10)) + cell.fraction;
    if (!Number.isFinite(v)) throw new CleanerError("export", ["xlsx", column]);
    const z = cell.z ? "yyyy-mm-dd " + cell.z : cell.v.includes("T") ? dateTime : date;
    return { t: "n", v, z };
  }
  if (cell.t === "n" && !Number.isFinite(cell.v)) {
    throw new CleanerError("export", ["xlsx", column]);
  }
  if (cell.t === "n" && cell.z) return { t: "n", v: cell.v, z: cell.z };
  if (cell.t === "n" || cell.t === "b") return { t: cell.t, v: cell.v };
  return cell.v;
}

// SheetJS writes the reverse lookup of wb.SSF and allocates unknown codes from 60.
// Supply every used format explicitly, without inheriting the global format table.
function formatTable(formats: Map<string, string>) {
  const table: Record<number, string> = { 0: "General", 14: date, 22: dateTime };
  let id = 164;
  for (const [format, address] of formats) {
    if (format === date || format === dateTime || format === "General") continue;
    if (id > 392) throw new CleanerError("export", ["xlsx", address]);
    table[id++] = format;
  }
  return table;
}

function prepare(field: Field, state: State, address: () => string): Field {
  if (typeof field !== "string") {
    if (field && typeof field === "object" && field.z) {
      const format = String(field.z);
      if (!state.formats.has(format)) state.formats.set(format, address());
    }
    return field;
  }
  // Even a missing final underscore can be supplied by an adjacent encoded CR.
  const text = field.replace(/_(?=x[0-9a-f]{4})/gi, "_x005F_");
  if (field.length > limits.characters) state.long.push(address());
  else if (text.length > limits.characters) state.escaped.push(address());
  return { t: "s", v: text };
}

// Process input in batches to bound the number of temporary row arrays.
function worksheet(
  name: string,
  length: number,
  entry: (index: number) => Field[],
  state: State,
  address: Address = (r, c) => ({ r, c }),
  prefix = name + "!",
) {
  if (length > limits.rows) {
    throw new CleanerError("dimensions", [String(entry(0).length), String(length)]);
  }
  const sheet = XLSX.utils.sheet_new({ dense: true });
  for (let start = 0; start < length; start += 1024) {
    const batch: Field[][] = [];
    for (let r = start; r < Math.min(start + 1024, length); r++) {
      const row = entry(r);
      if (row.length > limits.columns) {
        throw new CleanerError("dimensions", [String(row.length), String(length)]);
      }
      row.forEach((field, c) => {
        row[c] = prepare(field, state, () => prefix + XLSX.utils.encode_cell(address(r, c)));
      });
      batch.push(row);
    }
    XLSX.utils.sheet_add_aoa(sheet, batch, { origin: start });
  }
  return sheet;
}

// Excel notation for the source sheet; a text file has no sheet, so no prefix.
function sourcePrefix(sheet: string | null | undefined) {
  if (!sheet) return "";
  return /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(sheet)
    ? sheet + "!"
    : "'" + sheet.replace(/'/g, "''") + "'!";
}

function sourceAddress(result: Result, context: ExportContext): Address {
  const { columns, rows } = result.output;
  const originals = new Map(result.decisions.ColumnNames.map((name, i) => [name, i]));
  const offset = context.firstColumn ?? 0;
  const positions = columns.map((name, i) => offset + (originals.get(name) ?? i));
  const header = context.headerRow ?? result.decisions.RowsBeforeHeader + 1;
  return (r, c) => ({
    r: (rows[r - 1]?.sourceRow ?? header) - 1,
    c: positions[c] ?? c,
  });
}

export function exportXlsx(
  result: Result,
  language: Language,
  log: boolean,
  context: ExportContext = {},
): ArrayBuffer {
  const book = XLSX.utils.book_new();
  const data = language === "fr" ? "Données" : "Data";
  const { columns, rows } = result.output;
  const state: State = { long: [], escaped: [], formats: new Map() };
  function row(index: number) {
    if (!index) return [...columns];
    const current = rows[index - 1];
    if (!current) throw new CleanerError("export", ["xlsx", data + "!A"]);
    return current.cells.map((cell, c) => value(cell, columns[c] ?? XLSX.utils.encode_col(c)));
  }
  const address = sourceAddress(result, context);
  const sheet = worksheet(data, rows.length + 1, row, state, address, sourcePrefix(context.sheet));
  XLSX.utils.book_append_sheet(book, sheet, data);
  if (log) {
    const name = language === "fr" ? "Journal" : "Log";
    const { entry, length } = journal(result, language, context);
    XLSX.utils.book_append_sheet(book, worksheet(name, length, entry, state), name);
  }
  if (state.escaped.length) {
    throw new CleanerError("escapedCells", [...state.long, ...state.escaped]);
  }
  if (state.long.length) throw new CleanerError("longCells", state.long);
  Object.assign(book, { SSF: formatTable(state.formats) });
  return XLSX.write(book, {
    type: "array",
    bookType: "xlsx",
    bookSST: true,
    compression: true,
  }) as ArrayBuffer;
}

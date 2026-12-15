import {
  CleanerError,
  type Cell,
  type Culture,
  type ProtectedCell,
  type Result,
  type Separator,
  type Table,
} from "../model";
import { clock24, formatTime, timeMask } from "../dates/time";
import { formatDateTime } from "../display";

function risky(text: string) {
  return /^[=+\-@＝＋－＠\t\r\n]/u.test(text) && !/^[+-]?\d[\d .,\u00a0\u202f]*$/u.test(text);
}

// A reader may split the text on either foreign separator. Each one is checked on
// its own: a piece between two semicolons keeps its commas, and the reverse.
function protectText(text: string) {
  const starts = new Set<number>(risky(text) ? [0] : []);
  for (const separator of [",", ";"]) {
    let index = text.indexOf(separator);
    while (index >= 0) {
      const start = text[index + 1] === '"' ? index + 2 : index + 1;
      const next = text.indexOf(separator, start);
      if (risky(text.slice(start, next < 0 ? undefined : next))) starts.add(start);
      index = next;
    }
  }
  let safe = text;
  for (const start of [...starts].sort((a, b) => b - a)) {
    safe = safe.slice(0, start) + "'" + safe.slice(start);
  }
  return safe;
}

export function protectedCells(output: Table): ProtectedCell[] {
  const list: ProtectedCell[] = [];
  for (const column of output.columns) {
    if (protectText(column) !== column) list.push({ column, sourceRow: null });
  }
  for (const { cells, sourceRow } of output.rows) {
    cells.forEach((cell, index) => {
      if (cell?.t === "s" && protectText(cell.v) !== cell.v) {
        list.push({ column: output.columns[index] ?? String(index + 1), sourceRow });
      }
    });
  }
  return list;
}

export function countPrefixes(output: Table) {
  return protectedCells(output).length;
}

function csvMask(format: string, value: number) {
  const mask = clock24(format);
  if (!mask.includes(".")) return mask;
  const ms = Math.round(Math.abs(value) * 86400000);
  if (ms % 10) return mask.replace(/\.0+$/u, ".000");
  return ms % 100 ? mask.replace(/\.0$/u, ".00") : mask;
}

function field(cell: Cell, culture: Culture, protect: boolean) {
  if (!cell) return "";
  if (cell.t === "d" && cell.z) {
    const mask = csvMask(cell.z, cell.fraction ?? 0);
    return formatDateTime(cell.v, mask, "en-US", cell.fraction);
  }
  if (cell.t === "n") {
    const mask = timeMask(cell);
    if (mask) return formatTime(cell.v, csvMask(mask, cell.v), culture);
    const text = String(cell.v);
    return culture === "fr-FR" ? text.replace(".", ",") : text;
  }
  if (cell.t === "s" && protect) return protectText(cell.v);
  return String(cell.v);
}

function quote(text: string, separator: Separator) {
  if (!text.includes(separator) && !/["\r\n]/.test(text)) return text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function exportCsv(
  result: Result,
  separator: Separator,
  protect: boolean,
): Uint8Array<ArrayBuffer> {
  const { output, decisions } = result;
  const encode = (cell: Cell, index: number) => {
    if (cell?.t === "n" && !Number.isFinite(cell.v)) {
      throw new CleanerError("export", ["csv", output.columns[index] ?? String(index + 1)]);
    }
    const text = field(cell, decisions.Culture, protect);
    // A single column has no delimiter to distinguish a decimal comma on reimport.
    const decimal = output.columns.length === 1 && /\d,\d+(?: [AP]M)?$/u.test(text);
    return quote(text, decimal ? "," : separator);
  };
  const lines = [output.columns.map((v, i) => encode({ t: "s", v }, i)).join(separator)];
  for (const row of output.rows) lines.push(row.cells.map(encode).join(separator));
  return new TextEncoder().encode("\ufeff" + lines.join("\r\n") + "\r\n");
}

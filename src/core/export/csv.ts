import {
  CleanerError,
  type Cell,
  type Culture,
  type ProtectedCell,
  type Result,
  type Separator,
  type Table,
} from "../model";
import { formatTime, isTimeFormat } from "../dates/time";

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

function field(cell: Cell, culture: Culture, protect: boolean) {
  if (!cell) return "";
  if (cell.t === "n") {
    if (cell.z && isTimeFormat(cell.z)) return formatTime(cell.v, cell.z);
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
    return quote(field(cell, decisions.Culture, protect), separator);
  };
  const lines = [output.columns.map((v, i) => encode({ t: "s", v }, i)).join(separator)];
  for (const row of output.rows) lines.push(row.cells.map(encode).join(separator));
  return new TextEncoder().encode("\ufeff" + lines.join("\r\n") + "\r\n");
}

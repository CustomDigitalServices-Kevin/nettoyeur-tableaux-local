import type { Flag, Grid, Result, Row } from "../model";
import type { Diagnostics } from "../profile/diagnostics";

export function ansiWarning(grid: Grid, rows: Row[], result: Result, messages: Diagnostics) {
  if (grid.encoding !== "windows-1252") return;
  const cells: { sourceRow: number; column: string }[] = [];
  const hints: string[] = [];
  for (const { sourceRow, cells: data } of rows) {
    result.decisions.ColumnNames.forEach((column, i) => {
      const cell = data[i];
      if (cell?.t !== "s" || !cell.v.includes("?")) return;
      cells.push({ sourceRow, column });
      if (cells.length > 100) return;
      const location = " " + messages.row + " " + String(sourceRow);
      if (/^\?\p{L}/u.test(cell.v)) hints.push("U+200B" + location);
      if (/\d\?\d{3}/u.test(cell.v)) hints.push("U+202F" + location);
    });
  }
  if (!cells.length) return;
  const examples = hints.length ? " (" + hints.join(", ") + ")" : "";
  const note = messages.ansiText + examples + ".";
  result.flags.push({ column: null, flag: "ansiQuestionMarks", count: cells.length, cells, note });
}

export function shiftedDate(
  flag: Flag,
  grid: Grid,
  i: number,
  result: Result,
  messages: Diagnostics,
): Flag {
  const failure = flag.failing?.[0];
  if (!failure || grid.separator !== "," || i < 1) return flag;
  const line = failure.sourceRow;
  const irregular = result.flags.some((f) => f.flag === "irregularRow" && f.sourceRow === line);
  const previous = grid.rows.find((row) => row.sourceRow === line)?.cells[i - 1];
  if (
    !irregular ||
    previous?.t !== "s" ||
    !/^\d{1,3}$/u.test(previous.v) ||
    !/^\d{3}\.\d+$/u.test(failure.value)
  ) {
    return flag;
  }
  const name = result.decisions.ColumnNames[i - 1] ?? "";
  const note = messages.shifted(String(line), previous.v, failure.value, name);
  const warning = { ...flag, note };
  delete warning.reason;
  return warning;
}

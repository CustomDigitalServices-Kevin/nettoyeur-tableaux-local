import type { Cell, Culture, Grid, Result, Row, Settings } from "../model";
import type { Diagnostics } from "../profile/diagnostics";
import { words } from "./text";

const keywords = new Set(["code", "postal", "zip", "id", "iban", "siret", "siren", "ean"]);
const widthOf = (c: Cell) => (c?.t === "n" && c.z && /^0{2,}$/u.test(c.z) ? c.z.length : null);

function inspect(rows: Row[], i: number) {
  const hints = new Set<string>();
  const widths = new Set<number | null>();
  const limited: number[] = [];
  let unsafe: number | undefined;
  let invalid = false;
  let text = false;
  let numeric = 0;
  for (const { cells, sourceRow } of rows) {
    const cell = cells[i];
    if (cell?.t === "s") {
      text = true;
      if (/^0\d+$/u.test(cell.v)) hints.add("leadingZero");
      if (/^\+\d+$/u.test(cell.v)) hints.add("plusDigits");
      if (/^\d{12,}$/u.test(cell.v)) hints.add("digits>=12");
    }
    if (cell?.t !== "n") continue;
    numeric++;
    widths.add(widthOf(cell));
    if (!Number.isInteger(cell.v) || cell.v < 0) invalid = true;
    else if (cell.v >= 1e11) {
      hints.add("digits>=12");
      if (cell.v >= 1e15) limited.push(sourceRow);
      if (!Number.isSafeInteger(cell.v)) unsafe ??= cell.v;
    }
  }
  return { hints, widths, limited, unsafe, invalid, text, numeric };
}

function reasons(info: ReturnType<typeof inspect>, keyword: boolean, messages: Diagnostics) {
  const { widths, hints, numeric, text } = info;
  const suffix = widths.size === 1 && numeric > 1 ? messages.xlsxOnly : "";
  const padded = Array.from(widths).flatMap((width) =>
    width ? ["zeroPadFormat(" + String(width) + ")" + suffix] : [],
  );
  const because = widths.size > 1 ? [...padded, ...hints] : [...hints, ...padded];
  if (keyword && text && because.length) because.push("headerKeyword");
  return because;
}

function rewrite(
  rows: Row[],
  i: number,
  column: string,
  widths: Set<number | null>,
  result: Result,
) {
  const width = widths.size === 1 ? (Array.from(widths)[0] ?? null) : null;
  result.decisions.Codes.push({ Column: column, Width: width });
  if (widths.size > 1) result.flags.push({ column, flag: "mNotEquivalent", reason: "codeWidths" });
  for (const { sourceRow, cells } of rows) {
    const c = cells[i];
    if (c?.t !== "n") continue;
    const raw = String(c.v);
    const v = raw.padStart(widthOf(c) ?? 0, "0");
    if (widths.size > 1 && raw !== v) {
      result.powerQueryOverrides.push({
        column,
        sourceRow,
        m: { t: "s", v: raw },
        reason: "codeWidths",
      });
    }
    cells[i] = { t: "s", v };
    result.counters.codesRecomposed++;
  }
}

// Replay a plain text lock through the final M type, after duplicate removal.
export function asText(rows: Row[], i: number, locale: Culture) {
  for (const { cells } of rows) {
    const cell = cells[i];
    if (cell?.t !== "n") continue;
    const value = String(cell.v);
    cells[i] = { t: "s", v: locale === "fr-FR" ? value.replace(".", ",") : value };
  }
}

export function protect(rows: Row[], result: Result, settings: Settings, messages: Diagnostics) {
  const textAfterDuplicates: number[] = [];
  result.decisions.ColumnNames.forEach((column, i) => {
    const info = inspect(rows, i);
    const keyword = words(column).some((word) => keywords.has(word));
    const because = reasons(info, keyword, messages);
    const locks = settings.choices.locks;
    const lock = locks && Object.hasOwn(locks, column) ? locks[column] : undefined;
    if (!info.text && !info.numeric) return;
    if (info.limited.length) {
      result.flags.push({ column, flag: "precisionLimited", cells: info.limited });
    }
    if (info.unsafe !== undefined) {
      const note = String(info.unsafe) + messages.unsafe;
      result.profile[column] = { kind: "number", note };
      return;
    }
    const strong = because.length > 0;
    if (!strong && keyword && !info.text && info.numeric) {
      result.flags.push({ column, flag: "possibleCode" });
    }
    if (lock === "text" && (!strong || info.invalid)) {
      textAfterDuplicates.push(i);
      result.profile[column] = { kind: "text" };
      return;
    }
    if (!strong || info.invalid || (lock !== "text" && (lock || !settings.rules.protectCodes))) {
      return;
    }
    result.profile[column] = { kind: "code", because };
    result.flags.push({ column, flag: "codeColumn" });
    rewrite(rows, i, column, info.widths, result);
  });
  return textAfterDuplicates;
}

export function sourceCell(grid: Grid, row: Row, i: number) {
  return grid.rows[row.sourceRow - (grid.rows[0]?.sourceRow ?? 1)]?.cells[i] ?? null;
}

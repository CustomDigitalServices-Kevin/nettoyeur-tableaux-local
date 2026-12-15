import type { Cell, Culture, Grid, Result, Row, Settings } from "../model";
import { dateMask, display } from "../display";
import { timeMask } from "../dates/time";
import type { Diagnostics } from "../profile/diagnostics";
import { hasFraction, hasLeadingZeros } from "../profile/numbers";
import { words } from "./text";

const keywords = new Set(["code", "postal", "zip", "id", "iban", "siret", "siren", "ean"]);
const widthOf = (c: Cell) => (c?.t === "n" && c.z && /^0{2,}$/u.test(c.z) ? c.z.length : null);

function paddedWidth(c: Cell) {
  if (c?.t !== "n" || !Number.isSafeInteger(c.v)) return 0;
  const width = widthOf(c) ?? 0;
  return width && width > String(Math.abs(c.v)).length ? width : 0;
}

function inspect(rows: Row[], i: number, locale: Culture) {
  const hints = new Set<string>();
  const widths = new Set<number | null>();
  const limited: number[] = [];
  let unsafe: number | undefined;
  let invalid = false;
  let text = false;
  let numeric = 0;
  const kinds = new Set<string>();
  let fractionalTime = false;
  let padded = false;
  let grouped = false;
  for (const { cells, sourceRow } of rows) {
    const cell = cells[i];
    if (cell?.t === "s") {
      text = true;
      if (hasFraction(cell.v, locale)) invalid = true;
      if (hasLeadingZeros(cell.v, locale)) {
        hints.add("leadingZero");
        if (/\D/u.test(cell.v)) grouped = true;
      }
      if (/^\+\d+$/u.test(cell.v)) hints.add("plusDigits");
      if (/^\d{12,}$/u.test(cell.v)) hints.add("digits>=12");
    }
    if (cell?.t !== "n") continue;
    const mask = timeMask(cell);
    kinds.add(!mask ? "number" : mask.includes("[") ? "duration" : "clock");
    if (mask) {
      if (mask.includes(".")) fractionalTime = true;
      invalid = true;
      continue;
    }
    if (paddedWidth(cell)) padded = true;
    numeric++;
    widths.add(widthOf(cell));
    if (Number.isInteger(cell.v) && (cell.v >= 1e15 || cell.v < Number.MIN_SAFE_INTEGER)) {
      limited.push(sourceRow);
    }
    if (!Number.isInteger(cell.v) || cell.v < 0) invalid = true;
    else if (cell.v >= 1e11) {
      hints.add("digits>=12");
      if (!Number.isSafeInteger(cell.v)) unsafe ??= cell.v;
    }
  }
  return {
    hints,
    widths,
    limited,
    unsafe,
    invalid,
    text,
    numeric,
    mixedKinds: kinds.size > 1,
    fractionalTime,
    padded,
    grouped,
  };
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
export function asText(rows: Row[], i: number, result: Result) {
  const column = result.decisions.ColumnNames[i] ?? "";
  for (const { cells, sourceRow } of rows) {
    const cell = cells[i];
    if (!cell || cell.t === "s") continue;
    if (cell.t === "d" && cell.v === "1900-02-29") {
      result.flags.push({
        column,
        flag: "fictitiousDate",
        sourceRow,
      });
      result.flags.push({ column, flag: "mNotEquivalent", reason: "fictitiousDate" });
      result.powerQueryOverrides.push({
        column,
        sourceRow,
        reason: "fictitiousDate",
        m: { t: "s", v: result.decisions.Culture === "fr-FR" ? "01/03/1900" : "03/01/1900" },
      });
    }
    const text = display(cell, result.decisions.Culture, true);
    const width = paddedWidth(cell);
    const v =
      width && text.startsWith("-")
        ? "-" + text.slice(1).padStart(width, "0")
        : text.padStart(width, "0");
    cells[i] = { t: "s", v };
  }
}

export function comparisonMask(cell: Cell, usePadding: boolean) {
  if (cell && (cell.t === "d" || (usePadding && paddedWidth(cell)))) return cell.z ?? "";
  return timeMask(cell);
}

function rememberFormat(rows: Row[], i: number, column: string, result: Result, locked: boolean) {
  const formats = new Set<string>();
  for (const { cells } of rows) {
    const cell = cells[i];
    if (!cell) continue;
    formats.add(
      cell.t === "d"
        ? dateMask(cell.v, cell.z, result.decisions.Culture)
        : locked && widthOf(cell)
          ? (cell.z ?? "")
          : timeMask(cell),
    );
  }
  if (formats.size > 1) {
    result.flags.push({ column, flag: "mNotEquivalent", reason: "mixedFormats" });
    return;
  }
  const [Mask] = formats;
  if (Mask) (result.decisions.ColumnFormats ??= []).push({ Column: column, Mask });
}

export function protect(rows: Row[], result: Result, settings: Settings, messages: Diagnostics) {
  const textAfterDuplicates: number[] = [];
  result.decisions.ColumnNames.forEach((column, i) => {
    const info = inspect(rows, i, settings.dataLocale);
    const keyword = words(column).some((word) => keywords.has(word));
    const because = reasons(info, keyword, messages);
    const locks = settings.choices.locks;
    const lock = locks && Object.hasOwn(locks, column) ? locks[column] : undefined;
    if (info.limited.length) {
      result.flags.push({ column, flag: "precisionLimited", cells: info.limited });
    }
    const strong = because.length > 0;
    if (!strong && keyword && !info.text && info.numeric) {
      result.flags.push({ column, flag: "possibleCode" });
    }
    if (info.mixedKinds && result.decisions.RemoveDuplicates) {
      result.decisions.AmbiguousDuplicates = true;
      result.flags.push({ column, flag: "mNotEquivalent", reason: "ambiguousDuplicates" });
    }
    const invalidCode = info.invalid || info.unsafe !== undefined;
    const { protectCodes, convertNumbers } = settings.rules;
    const automatic =
      !lock && convertNumbers && (settings.choices.numberColumns?.includes(column) ?? true);
    const conflict =
      (info.hints.has("leadingZero") || (info.padded && (protectCodes || lock === "number"))) &&
      (lock === "number" || (automatic && (invalidCode || !protectCodes || info.grouped)));
    if (conflict) result.flags.push({ column, flag: "leadingZeros" });
    const text = (conflict && !lock && protectCodes) || lock === "text";
    const plain = text && (!strong || invalidCode || conflict);
    if (lock === "text" || info.fractionalTime)
      rememberFormat(rows, i, column, result, lock === "text");
    if (info.unsafe !== undefined && !text) {
      const note = String(info.unsafe) + messages.unsafe;
      result.profile[column] = { kind: "number", note };
      return;
    }
    if (plain) {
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
    if (lock === "text") textAfterDuplicates.push(i);
  });
  return textAfterDuplicates;
}

export function sourceCell(grid: Grid, row: Row, i: number) {
  return grid.rows[row.sourceRow - (grid.rows[0]?.sourceRow ?? 1)]?.cells[i] ?? null;
}

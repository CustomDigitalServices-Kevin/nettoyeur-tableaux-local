import type { Failure, Flag, Grid, MType, Order, Profile, Result, Row, Settings } from "../model";
import type { Diagnostics } from "../profile/diagnostics";
import { dateProfile, parseDate, resolveDate } from "../profile/dates";
import { parseNumber } from "../profile/numbers";
import { clock } from "../dates/serial";
import { display } from "../display";
import { isTimeFormat, timeMask } from "../dates/time";
import { sourceCell } from "./codes";
import { shiftedDate } from "./notes";

interface Context {
  messages: Diagnostics;
  grid: Grid;
  result: Result;
  settings: Settings;
  data: Row[];
  irregular: Set<number>;
  blocked: boolean;
  headerFields: number;
  formulas: Set<string>;
}

interface Column extends Context {
  column: string;
  i: number;
  values: Failure[];
  lock: string | undefined;
  letters: string;
}

function letters(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

function numbers(ctx: Column): Profile {
  const { column, values, settings, result, data, i, lock, grid } = ctx;
  const { choices, rules, dataLocale: locale } = settings;
  const requested = lock === "number" || (choices.numberColumns?.includes(column) ?? false);
  const parsed = values.map(({ value }) => parseNumber(value, locale));
  const failing = values.filter((_, index) => parsed[index] === null);
  // A single integer string alone is weak evidence of a numeric column.
  const solitary = values.length === 1 && /^\d+$/u.test(values[0]?.value ?? "");
  const candidate =
    requested ||
    (!failing.length && (rules.convertNumbers || !solitary)) ||
    (rules.convertNumbers && failing.length * 2 < values.length);
  if (!candidate) return { kind: "text" };
  const enabled =
    lock === "number" || (!lock && rules.convertNumbers && (requested || !choices.numberColumns));
  if (!enabled || ctx.blocked) return { kind: "numberText", locale };
  if (failing.length) {
    const ansi =
      grid.encoding === "windows-1252" && failing.every((x) => /\d\?\d{3}/u.test(x.value));
    const problem: Flag = { column, flag: "conversionBlocked", failing };
    if (ansi) problem.note = ctx.messages.ansiNumber;
    else problem.reason = "invalidNumbers";
    result.flags.push(problem);
  } else if (parsed.includes("precision")) {
    const lost = values.filter((_, index) => parsed[index] === "precision");
    result.flags.push({ column, flag: "conversionBlocked", reason: "precision", failing: lost });
  } else {
    const allow = lock === "number" || !rules.protectCodes;
    result.decisions.Numbers.push({
      Column: column,
      Culture: locale,
      ...(allow ? { AllowLeadingZeros: true } : {}),
    });
    const limited: number[] = [];
    let index = 0;
    for (const { cells, sourceRow } of data) {
      const c = cells[i];
      if (c?.t !== "s") continue;
      const v = parsed[index++];
      if (typeof v === "number") {
        if (Math.abs(v) > Number.MAX_SAFE_INTEGER) limited.push(sourceRow);
        cells[i] = { t: "n", v };
        result.counters.numbersConverted++;
      }
    }
    if (limited.length) result.flags.push({ column, flag: "precisionLimited", cells: limited });
  }
  return { kind: "numberText", locale };
}

function textProfile(ctx: Column, forceDates = false): Profile {
  const { column, result, grid, i, values, settings, lock, irregular, messages } = ctx;
  const { choices, rules } = settings;
  // Surplus fields can be shifted fragments of another column. Keep their source text.
  if (i >= ctx.headerFields && !lock) return { kind: "text" };
  if (lock === "number") return numbers(ctx);
  const diagnosis = dateProfile(column, values, forceDates || lock === "date", irregular, messages);
  if (!diagnosis) return numbers(ctx);
  const { profile, separator, flag } = diagnosis;
  const orders = choices.dateOrder;
  const choice = orders && Object.hasOwn(orders, column) ? orders[column] : undefined;
  const enabled =
    !ctx.blocked && (lock === "date" || (!lock && (rules.convertDates || choice !== undefined)));
  if (enabled && !flag) {
    const failing = values.filter(({ value }) => {
      const date = parseDate(value);
      const iso = date?.YMD ?? date?.DMY ?? date?.MDY;
      return iso && iso < "1900-01-01";
    });
    if (failing.length) {
      result.flags.push({ column, flag: "conversionBlocked", reason: "before1900", failing });
      return profile;
    }
  }
  if (flag) {
    if (flag.flag === "twoDigitYear" || enabled) {
      result.flags.push(shiftedDate(flag, grid, i, result, messages));
    }
    return profile;
  }
  const order = resolveDate(profile, choice);
  if (!order) {
    const proposedOrder = profile.proposedOrder ?? null;
    result.flags.push({ column, flag: "dateOrderChoiceRequired", proposedOrder });
  } else if (enabled) {
    convertDates(ctx, order, separator);
  }
  return profile;
}

function convertDates(ctx: Column, order: Order, separator: string) {
  const { result, column, values, data, i } = ctx;
  const failing = values.filter(({ value }) => !parseDate(value)?.[order]);
  if (failing.length) {
    result.flags.push({ column, flag: "conversionBlocked", reason: "invalidDates", failing });
    return;
  }
  result.decisions.Dates.push({ Column: column, Order: order, Separator: separator });
  for (const { cells } of data) {
    const c = cells[i];
    if (c?.t !== "s") continue;
    const v = parseDate(c.v)?.[order];
    if (v) {
      cells[i] = { t: "d", v };
      result.counters.datesConverted++;
    }
  }
}

function classify(ctx: Column) {
  const { grid, i, data, values } = ctx;
  const types = new Set<MType | "time">();
  const errors: Failure[] = [];
  let formulaZeroes = 0;
  let nonEmpty = 0;
  for (const row of data) {
    const cell = row.cells[i];
    if (!cell) continue;
    nonEmpty++;
    const raw = sourceCell(grid, row, i);
    if (raw?.t === "e") errors.push({ sourceRow: row.sourceRow, value: raw.v });
    if (cell.t === "s") {
      values.push({ sourceRow: row.sourceRow, value: cell.v });
      types.add("text");
    } else if (cell.t === "b") types.add("logical");
    else if (cell.t === "d") types.add(cell.v.includes("T") ? "datetime" : "date");
    else if (cell.t === "n") {
      if (raw?.z === "0" && ctx.formulas.has(ctx.letters + String(row.sourceRow))) formulaZeroes++;
      if (cell.z === "dd/mm/yyyy" && !grid.date1904 && Math.floor(cell.v) === 60) types.add("date");
      else if (cell.z && isTimeFormat(cell.z)) types.add("time");
      else types.add("number");
    }
  }
  const first = Array.from(types)[0];
  const type = types.size === 1 ? first : undefined;
  return { type, types, errors, allZero: nonEmpty > 0 && formulaZeroes === nonEmpty };
}

function nativeFlags(ctx: Column) {
  const { data, column, i, result, grid } = ctx;
  const reasons = new Set<"timeOfDay" | "fictitiousDate" | "fractionalTimeText">();
  for (const { sourceRow, cells } of data) {
    const c = cells[i];
    if (c?.t !== "n" || !c.z) continue;
    const mask = timeMask(c);
    if (mask.includes(".") && result.decisions.ColumnFormats?.some((k) => k.Column === column)) {
      const reason = "fractionalTimeText";
      reasons.add(reason);
      result.powerQueryOverrides.push({
        column,
        sourceRow,
        reason,
        m: { t: "s", v: display(c, result.decisions.Culture, true) },
      });
      continue;
    }
    if (!grid.date1904 && c.z === "dd/mm/yyyy" && Math.floor(c.v) === 60) {
      const reason = "fictitiousDate";
      result.flags.push({ flag: reason, column, sourceRow });
      reasons.add(reason);
      result.powerQueryOverrides.push({
        column,
        sourceRow,
        reason,
        m: { t: "d", v: "1900-03-01" },
      });
    } else if (c.v >= 0 && c.v < 1 && /^[hms:]+(?: AM\/PM)?$/u.test(mask)) {
      const reason = "timeOfDay";
      reasons.add(reason);
      result.powerQueryOverrides.push({
        column,
        sourceRow,
        reason,
        m: { t: "d", v: "1899-12-31" + clock(c.v) },
      });
    }
  }
  for (const reason of reasons) result.flags.push({ column, flag: "mNotEquivalent", reason });
}

function describe(ctx: Column): Profile {
  const { column, grid, data, i, result } = ctx;
  const { type, types, errors, allZero } = classify(ctx);
  if (errors.length) {
    result.flags.push({ column, flag: "errorValues", count: errors.length, cells: errors });
    return { kind: "text", errorValues: errors.length };
  }
  const existing = result.profile[column];
  if (existing) return existing;
  if (type === "date") return grid.date1904 ? { kind: "date", date1904: true } : { kind: "date" };
  if (type === "datetime") return { kind: "dateTime" };
  if (type === "logical") return { kind: "boolean" };
  if (type === "time") return { kind: "time" };
  if (type === "number") {
    if (allZero) return { kind: "number", note: ctx.messages.formulaZero };
    for (const row of data) {
      const raw = sourceCell(grid, row, i);
      if (raw?.z === "0") row.cells[i] = raw;
    }
    return { kind: "number" };
  }
  if (type === "text") return textProfile(ctx);
  if (types.size === 2 && types.has("text")) {
    if (types.has("number") && ctx.lock !== "date") return numbers(ctx);
    if (types.has("date") && ctx.lock !== "number") return textProfile(ctx, true);
  }
  return { kind: "mixed" };
}

export function processColumn(context: Context, i: number, column: string) {
  const { result, settings, data } = context;
  const locks = settings.choices.locks;
  const lock = locks && Object.hasOwn(locks, column) ? locks[column] : undefined;
  const address = letters(i + (context.grid.firstColumn ?? 0));
  const ctx: Column = { ...context, i, column, letters: address, values: [], lock };
  nativeFlags(ctx);
  result.profile[column] = describe(ctx);
  ctx.values = [];
  const { types, type } = classify(ctx);
  if (lock === "number" && type === "number") {
    for (const { cells } of data) {
      const c = cells[i];
      if (c?.t === "n" && /^0{2,}$/u.test(c.z ?? "")) cells[i] = { t: "n", v: c.v };
    }
  }
  if (type && type !== "time") {
    const allow = type === "number" && lock === "number" && result.decisions.Source === "xlsx";
    result.decisions.Types.push({
      Column: column,
      Type: type,
      ...(allow ? { AllowLeadingZeros: true } : {}),
    });
  }
  if (types.has("text") && types.has("number")) {
    const numbers = data.filter(({ cells }) => cells[i]?.t === "n").length;
    result.flags.push({ column, flag: "mixedColumn", numbers, texts: ctx.values.length });
  }
}

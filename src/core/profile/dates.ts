import type { Failure, Flag, Order, Profile } from "../model";
import type { Diagnostics } from "./diagnostics";

const short = /^\d{1,2}([/.-])\d{1,2}\1\d{2}$/u;
const pattern = /^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})$/u;

function iso(y: string, m: string, d: string) {
  if (y.length !== 4 || Number(y) === 0 || m.length > 2 || d.length > 2) return null;
  const text = [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
  const date = new Date(text + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(text) ? text : null;
}

export function parseDate(value: string) {
  const match = pattern.exec(value);
  if (!match) return null;
  const [, a = "", separator = "", b = "", c = ""] = match;
  return { separator, DMY: iso(c, b, a), MDY: iso(c, a, b), YMD: iso(a, b, c) };
}

interface Diagnosis {
  profile: Profile;
  flag?: Flag;
  separator: string;
}

function invalid(
  column: string,
  failing: Failure[],
  mixed: boolean,
  shifted: boolean,
  messages: Diagnostics,
): Diagnosis {
  const values = failing.slice(0, 100).map(({ value }) => messages.quote(value));
  const line = shifted ? " (" + messages.row + " " + String(failing[0]?.sourceRow) + ")" : "";
  let reason = String(values[0]) + line + messages.invalidDate;
  if (failing.length > values.length) {
    reason =
      values.join(", ") + messages.more(failing.length - values.length) + messages.invalidDates;
  } else if (mixed) reason = messages.mixedOrders(values);
  else if (values.length > 1) {
    reason =
      values.slice(0, -1).join(", ") + messages.and + String(values.at(-1)) + messages.invalidDates;
  }
  return {
    profile: { kind: "incoherent", reason, needsChoice: false },
    separator: "",
    flag: {
      column,
      flag: "conversionBlocked",
      reason: mixed ? "mixedDateOrders" : "invalidDates",
      failing,
    },
  };
}

function classify(values: Failure[]) {
  const dmy: Failure[] = [];
  const mdy: Failure[] = [];
  const bad: Failure[] = [];
  let same = 0;
  let ambiguous = 0;
  let separator = "";
  let ymd: boolean | undefined;
  for (const entry of values) {
    const date = parseDate(entry.value);
    const yearFirst = Boolean(date?.YMD);
    if (
      !date ||
      (!date.DMY && !date.MDY && !date.YMD) ||
      (separator && date.separator !== separator) ||
      (ymd !== undefined && ymd !== yearFirst)
    ) {
      bad.push(entry);
      continue;
    }
    separator = date.separator;
    ymd = yearFirst;
    if (date.YMD) continue;
    if (!date.DMY) mdy.push(entry);
    else if (!date.MDY) dmy.push(entry);
    else if (date.DMY === date.MDY) same++;
    else ambiguous++;
  }
  return { dmy, mdy, bad, same, ambiguous, separator, ymd };
}

export function dateProfile(
  column: string,
  values: Failure[],
  forced: boolean,
  irregular: Set<number>,
  messages: Diagnostics,
): Diagnosis | null {
  const shaped = values.filter((x) => pattern.test(x.value)).length;
  if (!forced && shaped < values.length / 2) return null;
  const brief = values.filter(({ value }) => short.test(value));
  if (brief.length && shaped > values.length / 2) {
    const cells = brief.map(({ sourceRow }) => sourceRow);
    return {
      separator: "",
      profile: { kind: "text", note: messages.shortYear },
      flag: { column, flag: "twoDigitYear", cells },
    };
  }
  if (brief.length && !forced) return null;
  const { dmy, mdy, bad, same, ambiguous, separator, ymd } = classify(values);
  if (dmy[0] && mdy[0]) return invalid(column, [dmy[0], mdy[0]], true, false, messages);
  if (bad.length) {
    const shifted = bad.some((x) => irregular.has(x.sourceRow));
    return invalid(column, bad, false, shifted, messages);
  }
  const proposedOrder = ymd ? "YMD" : dmy.length ? "DMY" : mdy.length ? "MDY" : null;
  return {
    separator,
    profile: {
      kind: "dateText",
      proposedOrder,
      dmyOnly: dmy.length,
      mdyOnly: mdy.length,
      ambiguous,
      sameInBothOrders: same,
      needsChoice: ambiguous > 0,
    },
  };
}

export function resolveDate(profile: Profile, choice: Order | undefined): Order | null {
  return choice ?? (profile.needsChoice ? null : (profile.proposedOrder ?? "DMY"));
}

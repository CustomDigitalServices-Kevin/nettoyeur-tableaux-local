import type { Cell, Culture } from "./model";
import { clock24, clockMask, formatTime, formatTokens, roundedTime, timeMask } from "./dates/time";

// Excel's built-in short date is regional. Keep explicit numeric layouts when present.
export function dateMask(iso: string, z: string | undefined, culture: Culture, value?: number) {
  const tokens = formatTokens(z?.slice(0, 255) ?? "", value)
    .toLowerCase()
    .replace("jj", "dd");
  const layout =
    /^(?:yyyy[-/.]mm(?:[-/.]dd|$)|dd[-/.]mm(?:[-/.]yyyy|$)|mm[-/.](?:yyyy$|dd(?:[-/.]yyyy|$)))/u.exec(
      tokens,
    )?.[0];
  const date = layout?.replace("mm", "MM") ?? (culture === "fr-FR" ? "dd/MM/yyyy" : "MM/dd/yyyy");
  if (!iso.includes("T") || (/[yd]/u.test(tokens) && !/[hs]/u.test(tokens))) return date;
  const time = /[hs]/u.test(tokens) ? clockMask(tokens.slice(tokens.search(/[hs]/u))) : "";
  const fallback = iso.length > 19 ? "hh:mm:ss.000" : iso.length > 16 ? "hh:mm:ss" : "hh:mm";
  return date + " " + (time || fallback);
}

export function formatDateTime(iso: string, mask: string, culture: Culture, fraction?: number) {
  const [day = "", clock] = iso.split("T");
  if (!clock || !mask) return day;
  const value = fraction ?? Date.parse("1970-01-01T" + clock + "Z") / 86400000;
  const { text, carry } = roundedTime(value, mask, culture);
  const date = carry
    ? new Date(Date.parse(day) + carry * 86400000).toISOString().slice(0, 10)
    : day;
  return date + "T" + text;
}

export function display(cell: Cell | undefined, culture: Culture, locked = false): string {
  if (!cell) return "";
  if (cell.t === "b") {
    if (culture === "fr-FR") return cell.v ? "VRAI" : "FAUX";
    return cell.v ? "TRUE" : "FALSE";
  }
  if (cell.t === "d") {
    const [mask = "", ...time] = dateMask(cell.v, cell.z, culture).split(" ");
    const format = time.join(" ");
    const [day = "", clock] = formatDateTime(
      cell.v,
      locked ? format : clock24(format),
      culture,
      cell.fraction,
    ).split("T");
    const [year = "", month = "", date = ""] = day.split("-");
    const result = mask.replace("yyyy", year).replace("MM", month).replace("dd", date);
    return clock ? result + " " + clock : result;
  }
  if (cell.t === "n") {
    const mask = timeMask(cell);
    if (mask) return formatTime(cell.v, locked ? mask : clock24(mask), culture);
    if (culture === "fr-FR") return String(cell.v).replace(".", ",");
  }
  return String(cell.v);
}

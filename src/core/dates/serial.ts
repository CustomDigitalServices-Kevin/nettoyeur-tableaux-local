import type { Cell } from "../model";
import { isTimeFormat } from "./time";

const day = 86_400_000;
const epoch = Date.UTC(1899, 11, 31);
const epoch1904 = Date.UTC(1904, 0, 1);

// The Excel 1900 calendar contains a nonexistent day between Feb 28 and Mar 1.
// Use only UTC arithmetic. These values represent wall time, not an instant.
export function serialToDate(serial: number, date1904: boolean): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial >= (date1904 ? 2_957_004 : 2_958_466)) {
    return null;
  }
  if (!date1904 && Math.floor(serial) === 60) return null;
  const start = date1904 ? epoch1904 : epoch;
  const offset = !date1904 && serial >= 61 ? serial - 1 : serial;
  const iso = new Date(start + Math.round(offset * day)).toISOString();
  return iso.slice(0, 10);
}

export function dateToSerial(iso: string): number {
  const ms = Date.parse(iso + (iso.includes("T") ? "Z" : "T00:00Z"));
  const value = (ms - epoch) / day;
  return value >= 60 ? value + 1 : value;
}

export function clock(serial: number) {
  const fraction = Math.round((serial % 1) * day);
  const end = fraction % 60_000 === 0 ? 16 : fraction % 1000 === 0 ? 19 : 23;
  return new Date(fraction).toISOString().slice(10, end);
}

export function boundedFormat(z: string) {
  return z.slice(0, 255);
}

function formatTokens(z: string) {
  let tokens = "";
  for (let i = 0; i < z.length; i++) {
    const char = z.charAt(i);
    if (char === ";") break;
    if (char === "\\" || char === "_") {
      i++;
    } else if (char === '"' || char === "[") {
      const end = z.indexOf(char === "[" ? "]" : '"', i + 1);
      if (end < 0) break;
      if (char === "[" && /^[hms]+$/i.test(z.slice(i + 1, end))) tokens += z.slice(i, end + 1);
      i = end;
    } else tokens += char;
  }
  return tokens;
}

export function nativeCell(cell: Cell, date1904: boolean): Cell {
  if (!cell) return null;
  if (cell.t !== "n") return { t: cell.t, v: cell.v } as Cell;
  const { v } = cell;
  const z = cell.z && boundedFormat(cell.z);
  const numeric = { t: "n", v } as const;
  if (!z) return numeric;
  const tokens = formatTokens(z);
  const time = isTimeFormat(tokens);
  if (!/[yd]/i.test(tokens) && (time || !/m/i.test(tokens))) {
    // Built-in format 20 is read as h:mm even for Excel's two-digit clock.
    return time ? { ...numeric, z: z === "h:mm" ? "hh:mm" : z } : numeric;
  }
  const date = serialToDate(v, date1904);
  if (!date) return { ...numeric, z: "dd/mm/yyyy" };
  return { t: "d", v: time || !Number.isInteger(v) ? date + clock(v) : date };
}

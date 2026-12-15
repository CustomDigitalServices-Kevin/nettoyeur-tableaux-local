import type { Cell, Culture } from "../model";

export function isTimeFormat(format: string) {
  return /[hs]|\[m+\]/i.test(format);
}

function matches(value: number, operator: string, limit: number) {
  if (operator === "<") return value < limit;
  if (operator === ">") return value > limit;
  if (operator === "<=") return value <= limit;
  if (operator === ">=") return value >= limit;
  return operator === "=" ? value === limit : value !== limit;
}

export function formatTokens(z: string, value = 1) {
  const sections: string[] = [];
  let conditional = false;
  let selected: boolean | undefined;
  let tokens = "";
  for (let i = 0; i <= z.length; i++) {
    const char = z.charAt(i);
    if (char === ";" || i === z.length) {
      if (conditional && selected !== false) return tokens;
      sections.push(tokens);
      if (sections.length === 3) break;
      tokens = "";
      selected = undefined;
    } else if (char === "\\" || char === "_" || char === "*") {
      i++;
    } else if (char === '"' || char === "[") {
      const end = z.indexOf(char === "[" ? "]" : '"', i + 1);
      if (end < 0) break;
      if (char === "[") {
        const tag = z.slice(i + 1, end);
        const condition = /^(<=|>=|<>|[<>=])(-?\d+(?:\.\d+)?)$/u.exec(tag);
        if (condition) {
          conditional = true;
          selected = matches(value, condition[1] ?? "", Number(condition[2]));
        } else if (/^[hms]+$/i.test(tag)) tokens += z.slice(i, end + 1);
      }
      i = end;
    } else tokens += char;
  }
  if (conditional) return "";
  return sections[value < 0 ? 1 : value === 0 ? 2 : 0] ?? sections[0] ?? tokens;
}

export function timeMask(cell: Cell) {
  if (cell?.t !== "n" || !cell.z || !isTimeFormat(cell.z)) return "";
  const format = formatTokens(cell.z, cell.v).toLowerCase();
  if (!isTimeFormat(format) || /[yd]/.test(format)) return "";
  return clockMask(format);
}

export function clockMask(format: string) {
  const clock = format.replace("am/pm", "");
  const suffix = clock === format ? "" : " AM/PM";
  const parts = ["h", "m", "s"].filter((unit) => clock.includes(unit));
  const fraction = /s\]?[.,](0{1,3})/.exec(format)?.[1];
  const mask = parts.map((u) => {
    if (u === "h" && suffix && !clock.includes("hh")) return "h";
    return clock.includes("[" + u) ? "[" + u + "]" : u + u;
  });
  return mask.join(":") + (fraction ? "." + fraction : "") + suffix;
}

export function clock24(mask: string) {
  return mask.replace(" AM/PM", "");
}

export function roundedTime(value: number, mask: string, culture: Culture) {
  const format = clock24(mask);
  const twelve = format !== mask;
  const seconds = /s/i.test(format);
  const digits = format.split(".")[1]?.length ?? 0;
  const scale = 10 ** digits;
  const ticks = Math.round(Math.abs(value) * (seconds ? 86400 * scale : 86400000));
  const total = seconds ? Math.floor(ticks / scale) : Math.floor(ticks / 60000) * 60;
  const fraction = digits
    ? (culture === "fr-FR" ? "," : ".") + String(ticks % scale).padStart(digits, "0")
    : "";
  const hours = Math.floor(total / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hh = twelve ? hours % 12 || 12 : /\[h+\]/i.test(format) ? hours : hours % 24;
  const hour = twelve && !format.includes("hh") ? String(hh) : pad(hh);
  const mm = /\[m+\]/i.test(format) ? Math.floor(total / 60) : Math.floor(total / 60) % 60;
  const ss = /\[s+\]/i.test(format) ? total : total % 60;
  const text =
    (value < 0 ? "-" : "") +
    [/[h]/i.test(format) && hour, /m/i.test(format) && pad(mm), seconds && pad(ss)]
      .filter(Boolean)
      .join(":") +
    fraction +
    (twelve ? (hours % 24 < 12 ? " AM" : " PM") : "");
  return { text, carry: Math.floor(total / 86400) };
}

export function formatTime(value: number, format: string, culture: Culture) {
  return roundedTime(value, format, culture).text;
}

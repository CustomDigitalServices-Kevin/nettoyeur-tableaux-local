import { CleanerError, type Decisions, type Language } from "../../model";
import body from "../../../../acceptance/reference-m/corps.m?raw";
import templates from "../../../../acceptance/reference-m/messages.json";

function control(ch: string) {
  const code = ch.charCodeAt(0);
  return code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029;
}

function literal(text: string) {
  let out = '"';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '"') out += '""';
    else if (ch === "#" && text[i + 1] === "(") out += "#(#)";
    else if (control(ch))
      out += "#(" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + ")";
    else out += ch;
  }
  return out + '"';
}

function typed(entries: [string, unknown][], column: string) {
  const [key, text] = entries[0] ?? [];
  const pattern = key === "$date" ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
  if (
    entries.length !== 1 ||
    (key !== "$date" && key !== "$datetime") ||
    typeof text !== "string" ||
    !pattern.test(text)
  ) {
    throw new CleanerError("export", ["m", column]);
  }
  return "#" + key.slice(1) + "(" + text.split(/[-T:]/).map(Number).join(", ") + ")";
}

export function serialize(
  value: unknown,
  root = true,
  column = "Decisions",
  names?: string[],
): string {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return literal(value);
  if (Array.isArray(value)) {
    const items = value.map((v: unknown, i) => serialize(v, false, names?.[i] ?? column));
    return "{" + items.join(", ") + "}";
  }
  if (typeof value !== "object") throw new CleanerError("export", ["m", column]);
  const record = value as Record<string, unknown>;
  const entries = Object.entries(record);
  if (entries.some(([key]) => key.startsWith("$"))) return typed(entries, column);
  const fields = entries.map(([key, v]) => {
    const label = typeof record.Column === "string" ? record.Column : key;
    if (!/^[a-z_]\w*$/i.test(key)) throw new CleanerError("export", ["m", label]);
    const headers =
      key === "OriginalHeader" ? (record.ColumnNames as string[] | undefined) : undefined;
    return key + " = " + serialize(v, false, label, headers);
  });
  return root
    ? "[\n        " + fields.join(",\n        ") + "\n    ]"
    : "[" + fields.join(", ") + "]";
}

function message(text: string) {
  const chunks = text.split(/\{(\d)\}/);
  if (chunks.length === 1) return literal(text);
  const count = new Set(chunks.filter((_, i) => i % 2)).size;
  const args = Array.from({ length: count }, (_, n) => "p" + String(n) + " as text");
  const pieces = chunks.map((part, i) => (i % 2 ? "p" + part : part && literal(part)));
  return "(" + args.join(", ") + ") as text => " + pieces.filter(Boolean).join(" & ");
}

export function generateM(name: string, decisions: Decisions, language: Language) {
  if (!decisions.OriginalHeader.length) throw new CleanerError("noHeader");
  const { header, folder, messages, bodyLine } = templates[language];
  const file = name.replace(/^.*[\\/]/s, "");
  const comment = Array.from(file, (ch) => (control(ch) ? " " : ch)).join("");
  const lines = header.map((line) => "    // " + line.replace("{fixture}", () => comment));
  const fields = Object.entries(messages).map(([key, text]) => key + " = " + message(text));
  return [
    "let",
    ...lines,
    "    FilePath = " + literal(folder + file) + ",",
    "    Decisions = " + serialize(decisions) + ",",
    "    // " + bodyLine,
    "    Messages = [",
    "        " + fields.join(",\n        "),
    "    ],",
    body,
  ].join("\n");
}

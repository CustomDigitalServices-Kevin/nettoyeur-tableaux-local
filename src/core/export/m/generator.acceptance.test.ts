import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cases } from "../../../test/oracles";
import templates from "../../../../acceptance/reference-m/messages.json";
import { CleanerError } from "../../model";
import { clean } from "../../rules";
import { generateM, serialize } from "./index";

for (const { id, fixture, decisions, language } of cases) {
  it("A-M-1 emits the exact LF-only reference bytes for " + id, () => {
    const script = generateM(fixture, decisions, language);
    expect(script).not.toContain("\r");
    expect(Buffer.from(script)).toEqual(readFileSync("acceptance/reference-m/" + id + ".m"));
  });
}

function example() {
  const entry = cases.find((item) => item.id === "injection.xlsx.entetes");
  if (!entry) throw Error("Missing injection case");
  return entry;
}

// The lead runs this script in Power Query to verify the exact names returned.
it("A-INJ-4 escapes quotes, control characters and literal M escape sequences", () => {
  const entry = example();
  const result = clean(entry.grid(), entry.settings);
  expect(result.output.columns).toEqual(['a"b', "tab\tx", "#(lf) littéral"]);
  const script = generateM(entry.fixture, result.decisions, "fr");
  expect(script).toContain('ColumnNames = {"a""b", "tab#(0009)x", "#(#)(lf) littéral"}');
  expect(serialize("\r\n\u007f\u0085\u2028\u2029")).toBe(
    '"#(000D)#(000A)#(007F)#(0085)#(2028)#(2029)"',
  );
});

it("A-M-1 strips local paths and prevents comment breaks, using culture in conversions", () => {
  const script = generateM("C:\\Private\\x\nin y.xlsx", example().decisions, "fr");
  expect(script).not.toContain("Private");
  expect(script).not.toContain("\nin y");
  expect(script).toContain('FilePath = "C:\\Dossier\\x#(000A)in y.xlsx"');
  expect(script).toContain("if v > 9007199254740991 then Stop(Messages[CodeTooLarge]");
  expect(script).toContain('Number.ToText(v, "0", "en-US")');
  expect(script).toContain("Number.From(Text.Remove(v, Thousands(k[Culture])), k[Culture])");
  expect(script).toContain(
    'Date.FromText(v, [Format = DateFormat(k[Order], k[Separator]), Culture = "fr-FR"])',
  );
});

it("A-M-2 translates comments and messages while preserving decisions and shared steps", () => {
  const { fixture, decisions } = example();
  const fr = generateM(fixture, decisions, "fr");
  const en = generateM(fixture, decisions, "en");
  expect(fr).toContain("Nettoyeur de tableaux local");
  expect(en).toContain("Local spreadsheet cleaner");
  expect(en).toContain('FilePath = "C:\\Folder\\injection.xlsx"');
  for (const [language, script] of [
    ["fr", fr],
    ["en", en],
  ] as const) {
    for (const fragment of templates[language].messages.HeaderChanged.split(/\{\d\}/)) {
      expect(script).toContain(fragment);
    }
  }
  const record = (script: string) =>
    script.slice(script.indexOf("    Decisions = "), script.indexOf("    // ----"));
  expect(record(fr)).toEqual(record(en));
  expect(fr.slice(fr.indexOf("    Stop = "))).toBe(en.slice(en.indexOf("    Stop = ")));
});

it("A-M-3 refuses M without a header to guard against reordered columns", () => {
  const decisions = { ...example().decisions, OriginalHeader: [] };
  for (const language of ["fr", "en"] as const) {
    expect(() => generateM("table.csv", decisions, language)).toThrow(
      expect.objectContaining({ code: "noHeader" }),
    );
  }
});

it("validates decision values and emits typed dates with integer components", () => {
  expect(serialize({ $date: "2025-01-02" })).toBe("#date(2025, 1, 2)");
  expect(serialize({ $datetime: "2025-01-02T03:04:00" })).toBe("#datetime(2025, 1, 2, 3, 4, 0)");
  for (const invalid of [
    Infinity,
    undefined,
    { "a b": 3 },
    { $bad: true },
    { $date: 1 },
    { $date: "1" },
    { $date: "2025-01-02", other: 3 },
  ]) {
    expect(() => serialize(invalid)).toThrow(CleanerError);
  }
});

it("ES14 names the format and the failing column for invalid M decisions", () => {
  const { decisions, fixture } = example();
  const invalid = { ...decisions, Codes: [{ Column: "Code", Width: NaN }] };
  expect(() => generateM(fixture, invalid, "en")).toThrow(
    expect.objectContaining({ code: "export", details: ["m", "Code"] }),
  );
  const invalidDate = { ...decisions, OriginalHeader: [{ $date: "?" }] };
  expect(() => generateM(fixture, invalidDate, "fr")).toThrow(
    expect.objectContaining({ details: ["m", decisions.ColumnNames[0]] }),
  );
});

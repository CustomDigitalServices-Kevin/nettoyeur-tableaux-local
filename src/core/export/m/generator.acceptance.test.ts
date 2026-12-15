import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readText } from "../../read/text";
import { readWorkbook } from "../../read/workbook";
import { cases, loadGrid } from "../../../test/oracles";
import templates from "../../../../acceptance/reference-m/messages.json";
import { CleanerError, defaultRules } from "../../model";
import { clean } from "../../rules";
import { generateM, serialize } from "./index";

for (const { id, fixture, decisions, language } of cases) {
  it("A-M-1 emits the exact LF-only reference bytes for " + id, () => {
    const script = generateM(fixture, decisions, language);
    expect(script).not.toContain("\r");
    expect(Buffer.from(script)).toEqual(readFileSync("acceptance/reference-m/" + id + ".m"));
  });
}

it("N01 accepts shorter postal numbers on monthly refresh", () => {
  const grid = loadGrid("identifiants.xlsx");
  grid.width = 1;
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "CP" }] },
    { sourceRow: 2, cells: [{ t: "n", v: 75001 }] },
    { sourceRow: 3, cells: [{ t: "s", v: "69001" }] },
  ];
  const result = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: {},
  });
  expect(result.decisions.Codes).toEqual([]);
  const script = generateM("source.xlsx", result.decisions, "fr");
  expect(script).not.toContain("ShortPostalCode");
  expect(script).not.toContain("MinDigits");
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "CP" }] },
    { sourceRow: 2, cells: [{ t: "n", v: 75001, z: "00000" }] },
    { sourceRow: 3, cells: [{ t: "n", v: 1000, z: "00000" }] },
  ];
  const locked = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: { locks: { CP: "text" } },
  });
  expect(locked.decisions.Codes).toEqual([{ Column: "CP", Width: 5 }]);
  expect(locked.flags).not.toContainEqual(expect.objectContaining({ reason: "mixedFormats" }));
});

it("N01 warns about mixed code widths even with duplicate removal", () => {
  const grid = loadGrid("identifiants.xlsx");
  grid.width = 1;
  grid.rows = grid.rows.slice(0, 4).map((row) => ({ ...row, cells: [row.cells[8] ?? null] }));
  const result = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: { ...defaultRules, removeDuplicates: true },
    choices: {},
  });
  expect(result.output.rows.map((row) => row.cells[0]?.v)).toEqual(["06000", "6000"]);
  expect(result.removedRows).toEqual([{ sourceRow: 4, reason: "duplicate", duplicateOf: 2 }]);
  expect(result.powerQueryOverrides).toContainEqual({
    column: "Code site",
    sourceRow: 2,
    reason: "codeWidths",
    m: { t: "s", v: "6000" },
  });
  expect(result.flags).toContainEqual({
    column: "Code site",
    flag: "mNotEquivalent",
    reason: "codeWidths",
  });
  const script = generateM("identifiants.xlsx", result.decisions, "fr");
  expect(result.decisions.Codes).toEqual([{ Column: "Code site", Width: null }]);
  expect(script).toContain('Text.PadStart(Number.ToText(v, "0", "en-US"), k[Width], "0")');
});

async function schedule(project: string, first: XLSX.CellObject, second: XLSX.CellObject) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Project", "Value"],
    ["A", first],
    [project, second],
  ]);
  XLSX.utils.book_append_sheet(book, sheet, "Sheet");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return clean((await readWorkbook(bytes)).grid(), {
    choices: {},
    rules: { ...defaultRules, removeDuplicates: true },
    headerRow: 1,
    dataLocale: "fr-FR",
  });
}

it("refreshes fractional timestamps independently of workbook edits", async () => {
  const stamp = { t: "n", v: 46000.5, z: "yyyy-mm-dd hh:mm:ss.00" } as const;
  const before = await schedule("B", stamp, stamp);
  const after = await schedule("Corrected", stamp, stamp);
  expect(after.decisions).toEqual(before.decisions);
  const script = generateM("source.xlsx", before.decisions, "fr");
  expect(script).toContain("Excel.Workbook(File.Contents(FilePath), null, true)");
  expect(script).not.toContain("WorkbookChanged");
});

it("N02 limits numeric duplicate stops to columns with mixed time kinds", async () => {
  const quantity = { t: "n", v: 30 } as const;
  const duration = { ...quantity, z: "[h]:mm" };
  for (const cell of [quantity, duration, { ...quantity, z: "hh:mm" }]) {
    const stock = await schedule("A", cell, cell);
    expect(stock.output.rows).toHaveLength(1);
    expect(stock.decisions.AmbiguousDuplicates).toBeUndefined();
    expect(stock.flags).not.toContainEqual(
      expect.objectContaining({ reason: "ambiguousDuplicates" }),
    );
  }
  const mixed = await schedule("A", quantity, duration);
  expect(mixed.output.rows).toHaveLength(2);
  expect(mixed.decisions.AmbiguousDuplicates).toBe(true);
  expect(mixed.flags).toContainEqual({
    column: "Value",
    flag: "mNotEquivalent",
    reason: "ambiguousDuplicates",
  });
  const script = generateM("stock.xlsx", mixed.decisions, "en");
  expect(script).toContain("Unique = Table.Distinct(Buffered)");
  expect(script).toContain(
    "if Decisions[AmbiguousDuplicates]? = true and NumericRows(Unique) < NumericRows(Buffered)",
  );
  expect(script).toContain("Stop(Messages[AmbiguousDuplicates])");
});

it("N03 skips preamble fields and reports surplus data at its original line", () => {
  const grid = readText(new TextEncoder().encode("Rapport;Janvier\nA;B\nabc;12").buffer, {
    separator: ";",
  }).grid();
  const result = clean(grid, {
    headerRow: 2,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: {},
  });
  expect(result.decisions.RowsBeforeHeader).toBe(1);
  const script = generateM("report.csv", result.decisions, "fr");
  expect(script).toContain("Table.TransformRows(Table.Skip(Raw, Decisions[RowsBeforeHeader])");
  expect(script).toContain(
    "Messages[TooManyFields](Text.From(Extra + Decisions[RowsBeforeHeader] + 1",
  );
});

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

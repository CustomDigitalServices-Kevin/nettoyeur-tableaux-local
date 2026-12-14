import { expect, it } from "vitest";
import { loadGrid } from "../../test/oracles";
import { defaultRules, type Settings } from "../model";
import { readText } from "../read/text";
import { clean } from ".";

const settings: Settings = {
  headerRow: 1,
  rules: { ...defaultRules, convertNumbers: true, convertDates: true },
  choices: {},
  dataLocale: "en-US",
};

function csv(text: string) {
  return readText(new TextEncoder().encode(text).buffer, { separator: ";" }).grid();
}

it("R6 A-NUM-1 blocks a decimal that changes on a binary64 round trip", () => {
  const result = clean(csv("Montant\n9007199254740993.25"), settings);
  expect(result.output.rows[0]?.cells).toStrictEqual([{ t: "s", v: "9007199254740993.25" }]);
  expect(result.flags).toStrictEqual([
    {
      flag: "conversionBlocked",
      column: "Montant",
      reason: "precision",
      failing: [{ sourceRow: 2, value: "9007199254740993.25" }],
    },
  ]);
  expect(result.counters.numbersConverted).toBe(0);
  expect(result.decisions.Numbers).toStrictEqual([]);
  expect(result.decisions.Types).toStrictEqual([{ Column: "Montant", Type: "text" }]);
});

it("R6 A-NUM-1 compares decimal values, including exponents in the shortest output", () => {
  const source = csv(
    "Montant\n0.30000000000000004\n1234567.890000000000\n000.00000010\n-1,234.50\n" +
      "123456789012345.00\n1000000000000000000000.00\n-0.00",
  );
  const result = clean(source, settings);
  expect(result.output.rows.map((row) => row.cells[0]?.v)).toStrictEqual([
    0.30000000000000004, 1234567.89, 1e-7, -1234.5, 123456789012345, 1e21, -0,
  ]);
  expect(result.flags).toStrictEqual([]);
  expect(result.decisions.Numbers).toStrictEqual([{ Column: "Montant", Culture: "en-US" }]);
});

it("R6 A-NUM-1 keeps the whole French column when one grouped value loses precision", () => {
  const values = ["-1,5", "9\u202f007\u202f199\u202f254\u202f740\u202f993,25", "0,125"];
  const result = clean(csv("Prix\n" + values.join("\n")), { ...settings, dataLocale: "fr-FR" });
  expect(result.output.rows.map((row) => row.cells[0]?.v)).toStrictEqual(values);
  expect(result.flags[0]?.reason).toBe("precision");
  expect(result.flags[0]?.failing).toStrictEqual([{ sourceRow: 3, value: values[1] }]);
});

it("A-DAT-12 refuses an entire date column before 1900 without affecting other dates", () => {
  const source = csv("Old;New\n15/08/1850;1900-01-01\n18/09/2010;2000-01-01");
  const result = clean(source, settings);
  expect(result.output.rows.map((row) => row.cells[0])).toStrictEqual([
    { t: "s", v: "15/08/1850" },
    { t: "s", v: "18/09/2010" },
  ]);
  expect(result.flags).toStrictEqual([
    {
      column: "Old",
      flag: "conversionBlocked",
      reason: "before1900",
      failing: [{ sourceRow: 2, value: "15/08/1850" }],
    },
  ]);
  expect(result.decisions.Dates).toStrictEqual([{ Column: "New", Order: "YMD", Separator: "-" }]);
  expect(result.counters.datesConverted).toBe(2);
});

it("A-ID-8 emits exactly the protected columns even with a text-only phone or a lock", () => {
  const grid = loadGrid("identifiants.xlsx");
  for (const choices of [{}, { locks: { "Code postal num": "text", EAN13: "keep" } }] as const) {
    const result = clean(grid, { ...settings, choices });
    const names = result.flags.filter((f) => f.flag === "codeColumn").map((f) => f.column);
    expect(result.decisions.Codes.map((item) => item.Column)).toStrictEqual(names);
    expect(result.decisions.Codes).toContainEqual({ Column: "Téléphone", Width: null });
    expect(names).not.toContain("Code postal num");
  }
});

it("A-HDR-9 reports all non-empty cells outside the retained range", () => {
  const grid = loadGrid("decale-dimension-courte.xlsx");
  const result = clean(grid, { ...settings, headerRow: 3 });
  expect(result.output.rows).toStrictEqual([{ sourceRow: 4, cells: [{ t: "n", v: 1 }] }]);
  expect(result.flags.at(-1)).toStrictEqual({
    column: null,
    flag: "outsideDimension",
    declaredRange: "B3:B4",
    cellsRange: "B3:C5",
    cellsOutside: 4,
  });
});

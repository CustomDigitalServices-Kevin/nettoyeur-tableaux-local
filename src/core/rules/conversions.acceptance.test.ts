import { expect, it } from "vitest";
import { loadGrid } from "../../test/oracles";
import { messages } from "../../i18n/messages";
import { generateM } from "../export/m";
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

it("N01 requires a column choice for leading zeros in delimited input and on refresh", () => {
  const result = clean(csv("A\n01000\n1.5"), settings);
  expect(result.output.rows[0]?.cells[0]).toStrictEqual({ t: "s", v: "01000" });
  expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
  expect(result.decisions.Numbers).toStrictEqual([]);
  const plain = clean(csv("A\n1000\n1.5"), settings);
  expect(generateM("a.csv", plain.decisions, "en")).toContain("Stop(Messages[LeadingZeros]");
});

it("N01 authorizes future leading zeros with a Number lock on CSV and native XLSX", () => {
  const choices = { locks: { Quantity: "number" } } as const;
  const source = csv("Quantity\n25");
  const parsed = clean(source, { ...settings, choices });
  expect(parsed.decisions.Numbers).toEqual([
    { Column: "Quantity", Culture: "en-US", AllowLeadingZeros: true },
  ]);
  const grid = loadGrid("identifiants.xlsx");
  grid.width = 1;
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "Quantity" }] },
    { sourceRow: 2, cells: [{ t: "n", v: 25 }] },
  ];
  const native = clean(grid, { ...settings, choices });
  expect(native.decisions.Types).toEqual([
    { Column: "Quantity", Type: "number", AllowLeadingZeros: true },
  ]);
  expect(generateM("stock.xlsx", native.decisions, "en")).toContain(
    'k[Type] = "number" and k[AllowLeadingZeros]? <> true',
  );
});

it("N01 converts padded amounts with a warning when code protection is off", () => {
  const input = csv("Amount\n000,25\n1,50");
  for (const protectCodes of [false, true]) {
    const result = clean(input, {
      ...settings,
      dataLocale: "fr-FR",
      rules: { ...settings.rules, protectCodes },
    });
    expect(result.output.rows.map((row) => row.cells[0]?.v)).toEqual(
      protectCodes ? ["000,25", "1,50"] : [0.25, 1.5],
    );
    expect(result.flags).toContainEqual({ column: "Amount", flag: "leadingZeros" });
    if (!protectCodes) expect(result.decisions.Numbers[0]?.AllowLeadingZeros).toBe(true);
  }
});

it("N01 protects grouped codes until an explicit number lock in either locale", () => {
  for (const code of ["01 000", "01\u00a0000", "0\u202f100", "01,000"]) {
    const dataLocale = code.includes(",") ? "en-US" : "fr-FR";
    const input = csv("Code\n" + code + (dataLocale === "fr-FR" ? "\n1,5" : "\n1.5"));
    const result = clean(input, { ...settings, dataLocale });
    expect(result.output.rows[0]?.cells[0]).toStrictEqual({ t: "s", v: code });
    expect(result.flags).toContainEqual({ column: "Code", flag: "leadingZeros" });
    expect(result.decisions.Numbers).toStrictEqual([]);
    const choices = { locks: { Code: "number" } } as const;
    const forced = clean(input, { ...settings, dataLocale, choices });
    expect(forced.output.rows[0]?.cells[0]?.t).toBe("n");
    const script = generateM("codes.csv", forced.decisions, "en");
    expect(script).toContain("AllowLeadingZeros = true");
    expect(script).toContain("Text.Remove(v, Thousands(Decisions[Culture]))");
  }
});

it("N01 warns about possible zero loss even when another value blocks conversion", () => {
  const choices = { locks: { Code: "number" } } as const;
  const result = clean(csv("Code\n01000\nabc"), { ...settings, choices });
  expect(result.flags.map((f) => f.flag)).toStrictEqual(["leadingZeros", "conversionBlocked"]);
  expect(result.output.rows[0]?.cells[0]).toStrictEqual({ t: "s", v: "01000" });
  expect(messages.fr.leadingZeros).toContain("si la conversion réussit");
  expect(messages.en.leadingZeros).toContain("if conversion succeeds");
});

it("N04 warns about exactly representable integers beyond the safe range", () => {
  const result = clean(csv("Montant\n9007199254740994,0\n1\n-9007199254740994,0"), {
    ...settings,
    dataLocale: "fr-FR",
  });
  expect(result.flags).toStrictEqual([
    { column: "Montant", flag: "precisionLimited", cells: [2, 4] },
  ]);
  expect(result.counters.numbersConverted).toBe(3);
});

it("N04 rejects rounded integers hidden by the shortest decimal representation", () => {
  for (const dataLocale of ["fr-FR", "en-US"] as const) {
    const value =
      dataLocale === "fr-FR" ? "1000000000000000100,0" : "-1,000,000,000,000,000,100.00";
    const result = clean(csv("A\n1\n" + value), { ...settings, dataLocale });
    expect(result.flags).toContainEqual({
      column: "A",
      flag: "conversionBlocked",
      reason: "precision",
      failing: [{ sourceRow: 3, value }],
    });
    expect(result.counters.numbersConverted).toBe(0);
    expect(result.decisions.Numbers).toStrictEqual([]);
    expect(result.output.rows[1]?.cells[0]).toStrictEqual({ t: "s", v: value });
  }
});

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
  const protectedResult = clean(source, settings);
  expect(protectedResult.output.rows[2]?.cells[0]?.v).toBe("000.00000010");
  expect(protectedResult.counters.numbersConverted).toBe(0);
  const result = clean(source, { ...settings, choices: { locks: { Montant: "number" } } });
  expect(result.output.rows.map((row) => row.cells[0]?.v)).toStrictEqual([
    0.30000000000000004, 1234567.89, 1e-7, -1234.5, 123456789012345, 1e21, -0,
  ]);
  expect(result.flags).toStrictEqual([
    { column: "Montant", flag: "leadingZeros" },
    { column: "Montant", flag: "precisionLimited", cells: [7] },
  ]);
  expect(result.decisions.Numbers).toStrictEqual([
    { Column: "Montant", Culture: "en-US", AllowLeadingZeros: true },
  ]);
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

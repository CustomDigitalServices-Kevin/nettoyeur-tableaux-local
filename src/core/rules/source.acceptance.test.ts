import { expect, it } from "vitest";
import { cases, loadGrid } from "../../test/oracles";
import { defaultRules, type Grid, type Settings } from "../model";
import { clean, detectHeader, detectCulture } from ".";

const defaults: Settings = { choices: {}, rules: defaultRules, headerRow: 1, dataLocale: "fr-FR" };
const full = { ...defaultRules, convertNumbers: true, convertDates: true };

it.each(cases.filter(({ fixture }) => fixture.startsWith("export-crm")))(
  "A-CRM-1 A-CRM-2 A-CRM-3 A-CRM-5 A-ID-6 $id",
  ({ grid, expected, settings }) => {
    const source = grid();
    expect(detectHeader(source)).toBe(3);
    expect(detectCulture(source, "en")).toBe("fr-FR");
    const result = clean(source, settings);
    expect(result.output).toEqual(expected.output);
    expect(result.profile).toEqual(expected.profile);
    expect(result.removedRows).toEqual(expected.removedRows);
    expect(result.flags).toEqual(expected.flags);
    const protectedNames = result.flags.filter((f) => f.flag === "codeColumn").map((f) => f.column);
    expect(protectedNames).toEqual(["Code postal", "SIRET"]);
    const withoutOrders = clean(source, { ...settings, choices: {} });
    const dates = withoutOrders.flags.filter((f) => f.flag === "dateOrderChoiceRequired");
    expect(dates.map((f) => f.proposedOrder)).toEqual(["DMY", null]);
    expect(withoutOrders.counters.datesConverted).toBe(0);
    expect(result.counters.datesConverted).toBe(settings.rules.convertDates ? 12 : 0);
  },
);

it("A-CRM-4 identifies lossy ANSI characters and declines partial numeric conversion", () => {
  const source = loadGrid("export-crm-fictif-ansi.csv");
  expect(source.fallback).toBe(true);
  expect(source.encoding).toBe("windows-1252");
  const result = clean(source, {
    ...defaults,
    headerRow: 3,
    rules: { ...full, harmonizeHeaders: true },
    choices: { numberColumns: ["Montant HT"] },
  });
  expect(result.output.columns).toContain("Date de création");
  expect(result.counters.numbersConverted).toBe(0);
  expect(result.flags.find((f) => f.flag === "ansiQuestionMarks")?.cells).toEqual([
    { sourceRow: 5, column: "Nom" },
    { sourceRow: 6, column: "Montant HT" },
  ]);
});

it("A-ID-1 A-ID-2 A-ID-3 A-ID-4 A-ID-5 A-ID-7 handles mixed code widths and precision", () => {
  const grid = loadGrid("identifiants.xlsx");
  const result = clean(grid, { ...defaults, rules: full });
  const col = (index: number) => result.output.rows.map((r) => r.cells[index]?.v);
  expect(col(0)[0]).toBe("12345678900011");
  expect(col(1)[0]).toBe("3017620422003");
  expect(col(2)[0]).toBe("FR7630006000011234567890189");
  expect(col(3)).toEqual(["+33612345678", "+33493000000", "0612345678", undefined]);
  expect(col(4)[1]).toBe(9876543210987654);
  expect(result.flags.find((f) => f.flag === "precisionLimited")?.cells).toEqual([2, 3, 4]);
  expect(col(5)[0]).toBe("1E10");
  expect(col(6)[0]).toBe(75008);
  expect(result.flags).toContainEqual({ flag: "possibleCode", column: "Code postal num" });
  expect(col(8)).toEqual(["06000", "6000", "06000", "060000"]);
  expect(result.flags).toContainEqual({
    flag: "mNotEquivalent",
    column: "Code site",
    reason: "codeWidths",
  });
  for (const column of ["Quantité", "Montant TVA", "Hôtel", "Validé"]) {
    expect(result.profile[column]).toEqual({ kind: "number" });
    expect(result.flags.some((f) => f.column === column)).toBe(false);
  }
  const override = clean(grid, {
    ...defaults,
    choices: { locks: { "Code postal num": "text", EAN13: "keep" } },
  });
  expect(override.output.rows[0]?.cells[6]?.v).toBe("75008");
  expect(override.output.rows[0]?.cells[1]?.t).toBe("n");
});

it("A-DUP-1 compares before number conversion but after whitespace and code normalization", () => {
  const result = clean(loadGrid("doublons.xlsx"), {
    ...defaults,
    rules: { ...full, removeDuplicates: true },
  });
  expect(result.counters).toMatchObject({
    duplicatesFound: 2,
    duplicatesCreatedByCleaning: 2,
    cellsTrimmed: 1,
    numbersConverted: 4,
  });
  expect(result.removedRows.map(({ sourceRow, duplicateOf }) => [sourceRow, duplicateOf])).toEqual([
    [3, 2],
    [5, 4],
  ]);
  expect(result.output.rows.slice(-2).map((r) => [r.sourceRow, r.cells[2]?.v])).toEqual([
    [6, 12.5],
    [7, 12.5],
  ]);
});

it("A-FX-2 A-FX-3 A-FX-4 retains cached values and reports error literals", () => {
  const result = clean(loadGrid("formules.xlsx", "Formules"), defaults);
  expect(result.output.rows.map((r) => r.cells.slice(1, 4).map((c) => c?.v))).toEqual([
    [20, "#N/A", true],
    [40, "#DIV/0!", false],
  ]);
  expect(result.flags.map((f) => [f.flag, f.count])).toEqual([["errorValues", 2]]);
  expect(result.decisions.Types.map((x) => x.Type)).toEqual([
    "number",
    "number",
    "text",
    "logical",
    "text",
  ]);
});

function csvSettings(grid: Grid): Settings {
  return {
    ...defaults,
    rules: full,
    headerRow: detectHeader(grid),
    dataLocale: detectCulture(grid, "en"),
  };
}

it("A-CSV-1 A-CSV-2 preserves all fields across encodings and suspends conversions", () => {
  const grids = ["utf8", "utf8-bom", "1252"].map((id) =>
    loadGrid("csv-cas-limites-" + id + ".csv"),
  );
  for (const grid of grids) {
    expect(grid.rows).toEqual(grids[0]?.rows);
    expect(grid.skippedLines).toBe(1);
    expect(grid.separator).toBe(";");
    const settings = csvSettings(grid);
    const result = clean(grid, settings);
    expect(result.output.columns.slice(-2)).toEqual(["Column5", "Column6"]);
    expect(result.output.rows[0]?.cells[1]?.v).toBe('Café "Le Zinc"');
    expect(result.output.rows[0]?.cells[3]?.v).toBe("ligne 1\r\nligne 2");
    expect(result.output.rows[3]?.cells.slice(2)).toEqual([null, null, null, null]);
    const irregular = result.flags.filter((f) => f.flag === "irregularRow");
    expect(irregular.map((f) => [f.sourceRow, f.fields])).toEqual([
      [5, 6],
      [6, 2],
    ]);
    expect(result.counters.numbersConverted).toBe(0);
    const confirmed = clean(grid, { ...settings, choices: { irregularRowsConfirmed: true } });
    expect(confirmed.counters.numbersConverted).toBe(3);
  }
});

it.each(cases.filter((x) => x.fixture.startsWith("csv-virgule")))(
  "A-CSV-3 A-CSV-4 $id blocks conversions until confirmed",
  ({ grid, settings, expected }) => {
    const source = grid();
    expect(source.separator).toBe(",");
    expect(detectCulture(source, "fr")).toBe("en-US");
    expect(source.rows[1]?.cells[1]?.v).toBe("Smith, John");
    expect(source.rows[1]?.cells[2]?.v).toBe("1,234.56");
    const blocked = clean(source, { ...settings, choices: { dateOrder: { Date: "MDY" } } });
    expect(blocked.counters).toMatchObject({ numbersConverted: 0, datesConverted: 0 });
    const result = clean(source, settings);
    expect(result.flags).toEqual(expected.flags);
    expect(result.output).toEqual(expected.output);
    expect(result.profile).toEqual(expected.profile);
  },
);

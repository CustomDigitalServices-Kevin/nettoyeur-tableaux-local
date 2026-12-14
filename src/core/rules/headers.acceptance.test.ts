import { expect, it } from "vitest";
import { loadGrid } from "../../test/oracles";
import { defaultRules, type Settings } from "../model";
import { clean, detectHeader } from ".";
import { unique } from "./headers";

const settings: Settings = { headerRow: 1, rules: defaultRules, choices: {}, dataLocale: "fr-FR" };
const harmonized = { ...settings, rules: { ...defaultRules, harmonizeHeaders: true } };

it("A-HDR-1 A-HDR-2 A-HDR-3 A-HDR-4 A-HDR-6 honors the selected row and keeps hidden data", () => {
  const grid = loadGrid("entetes.xlsx", "Entetes");
  expect(detectHeader(grid)).toBe(3);
  expect(clean(grid, settings).output.columns[0]).toBe("Rapport fictif");
  for (const options of [settings, harmonized]) {
    const result = clean(grid, { ...options, headerRow: 3 });
    expect(result.decisions.ColumnNames).toEqual(["Nom", "Nom_1", "Column3", "Montant", "Notes"]);
    expect(result.decisions.EmptyColumns).toEqual(["Notes"]);
    expect(result.output.rows.map((r) => r.sourceRow)).toEqual([4, 5, 6, 7]);
    expect(result.flags.map((f) => [f.sourceRow, f.flag])).toEqual([
      [5, "hiddenRow"],
      [7, "probableTotalRow"],
    ]);
  }
});

it("A-HDR-5 uses default names without consuming the first record", () => {
  const result = clean(loadGrid("sans-entete.xlsx"), { ...settings, headerRow: null });
  expect(result.output.columns).toEqual(["Column1", "Column2", "Column3"]);
  expect(result.output.rows[0]?.cells.map((c) => c?.v)).toContain("01000");
  expect(result.decisions.OriginalHeader).toEqual([]);
});

it("A-HDR-7 harmonizes before running one shared suffix counter", () => {
  const grid = loadGrid("entetes.xlsx", "Noms");
  const names = ["Column2", "Column2_1", "Nom", "Nom_2", "Nom_1"];
  expect(clean(grid, settings).output.columns).toEqual([...names, " Nom"]);
  expect(clean(grid, harmonized).output.columns).toEqual([...names, "Nom_3"]);
  expect(unique(["A", "A", "B", "B"])).toEqual(["A", "A_1", "B", "B_2"]);
  expect(unique(["A", "A_1", "A", "A"])).toEqual(["A", "A_1", "A_2", "A_3"]);
  expect(unique(["A", "A", "A", "A_1"])).toEqual(["A", "A_1", "A_2", "A_1_3"]);
});

it("A-HDR-8 uses physical row numbers and relative Power Query offsets", () => {
  for (const [file, width, offset] of [
    ["decale.xlsx", 2, 0],
    ["decale-dimension-fausse.xlsx", 5, 2],
  ] as const) {
    const grid = loadGrid(file);
    expect(grid.width).toBe(width);
    expect(grid.rows.at(-1)?.sourceRow).toBe(5);
    expect(detectHeader(grid)).toBe(3);
    const result = clean(grid, { ...settings, headerRow: 3 });
    expect(result.decisions.RowsBeforeHeader).toBe(offset);
    expect(result.output.columns).toEqual(["Code", "Nom"]);
    expect(result.decisions.EmptyColumns.length).toBe(width - 2);
  }
});

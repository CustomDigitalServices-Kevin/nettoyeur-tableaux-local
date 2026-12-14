import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { nativeCell } from "../core/dates/serial";
import { exportXlsx } from "../core/export/xlsx";
import { journal } from "../core/export/log";
import { defaultRules, type Cell, type Grid, type Language, type Settings } from "../core/model";
import { readFile } from "../core/read";
import { clean } from "../core/rules";
import { cases, loadGrid } from "./oracles";

const refused = new Set(["chiffre.xlsx", "pas-un-classeur.xlsx", "xlsx-tronque.xlsx"]);

for (const folder of ["acceptance/fixtures/", "acceptance/variants/"]) {
  const sources = readdirSync(folder).filter(
    (file) => file.endsWith(".xlsx") && !refused.has(file),
  );
  for (const file of sources) {
    it("R1 accepts all worksheets in " + folder + file, async () => {
      const data = Uint8Array.from(readFileSync(folder + file));
      const book = await readFile(file, data.buffer);
      expect(book.sheets.length).toBeGreaterThan(0);
      for (const name of book.sheets) {
        const grid = book.grid(name);
        expect(grid.sheet).toBe(name);
        expect(grid.rows.length).toBeGreaterThan(0);
      }
    });
  }
}

function sameCell(actual: Cell | undefined, expected: Cell) {
  if (!expected) {
    expect(actual).toBeNull();
    return;
  }
  if (expected.t === "d") {
    expect(nativeCell(actual ?? null, false)).toStrictEqual(expected);
    return;
  }
  expect(actual).toMatchObject(expected);
}

async function roundtrip(source: Grid, settings: Settings, language: Language) {
  const result = clean(source, settings);
  const context = {
    headerRow: settings.headerRow,
    firstColumn: source.firstColumn ?? 0,
    missingFormulas: source.missingFormulas,
  };
  const bytes = exportXlsx(result, language, true, context);
  const book = await readFile("output.xlsx", bytes);
  const names = language === "fr" ? ["Données", "Journal"] : ["Data", "Log"];
  expect(book.sheets).toStrictEqual(names);
  const data = book.grid(names[0]);
  const { columns, rows } = result.output;
  expect(data.width).toBe(columns.length);
  expect(data.formulas).toStrictEqual([]);
  expect(data.rows).toHaveLength(rows.length + 1);
  expect(data.rows[0]?.cells.map((cell) => cell?.v)).toStrictEqual(columns);
  rows.forEach(({ cells }, r) => {
    cells.forEach((value, c) => {
      sameCell(data.rows[r + 1]?.cells[c], value);
    });
  });
  const log = book.grid(names[1]);
  const expected = journal(result, language, context);
  expect(log.rows).toHaveLength(expected.length);
  log.rows.forEach(({ cells }, i) => {
    const row = expected.entry(i);
    const values = Array.from({ length: log.width }, (_, j) => row[j] ?? null);
    expect(cells.map((cell) => cell?.v ?? null)).toStrictEqual(values);
  });
}

it.each(cases)("R1 reads back the exported data and journal / $id", async (entry) => {
  await roundtrip(entry.grid(), entry.settings, entry.language);
});

it("R1 A-INJ-1 reads back every cell from the Injection export", async () => {
  await roundtrip(
    loadGrid("injection.xlsx", "Injection"),
    { choices: {}, rules: defaultRules, dataLocale: "fr-FR", headerRow: 1 },
    "fr",
  );
});

it("R1 R5 reads the literal escape probe and its journal through the application", async () => {
  const csv = new TextEncoder().encode("Title_x000A_\r\nDate_x0020_de");
  const source = await readFile("literal.csv", csv.buffer);
  await roundtrip(
    source.grid(),
    { choices: {}, rules: defaultRules, dataLocale: "fr-FR", headerRow: 1 },
    "fr",
  );
});

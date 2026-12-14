import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cases, loadGrid } from "../src/test/oracles";
import { defaultRules } from "../src/core/model";
import { readFile } from "../src/core/read";
import { clean } from "../src/core/rules";
import { exportCsv } from "../src/core/export/csv";
import { exportXlsx } from "../src/core/export/xlsx";

const output = "acceptance-out/";
mkdirSync(output, { recursive: true });

it.each(cases)("write $id for Excel", (entry) => {
  const grid = entry.grid();
  const result = clean(grid, entry.settings);
  const context = {
    headerRow: entry.settings.headerRow,
    firstColumn: grid.firstColumn ?? 0,
    missingFormulas: grid.missingFormulas,
  };
  const separator = entry.settings.dataLocale === "fr-FR" ? ";" : ",";
  const base = output + entry.id;
  const workbook = exportXlsx(result, entry.language, true, context);
  writeFileSync(base + ".xlsx", new Uint8Array(workbook));
  writeFileSync(base + ".csv", exportCsv(result, separator, true));
  expect(result.output).toEqual(entry.expected.output);
});

it.each([
  { name: "injection-trim.csv", trimEdges: true, separator: ";" },
  { name: "injection-sans-trim.csv", trimEdges: false, separator: ";" },
  { name: "injection-trim-virgule.csv", trimEdges: true, separator: "," },
] as const)("write the injection probe $name", ({ name, trimEdges, separator }) => {
  const grid = loadGrid("injection.xlsx", "Injection");
  const result = clean(grid, {
    rules: { ...defaultRules, trimEdges },
    choices: {},
    headerRow: 1,
    dataLocale: "fr-FR",
  });
  const bytes = Buffer.from(exportCsv(result, separator, true));
  writeFileSync(output + name, bytes);
  if (trimEdges && separator === ";") {
    const workbook = exportXlsx(result, "fr", true, {
      headerRow: 1,
      firstColumn: grid.firstColumn ?? 0,
      missingFormulas: grid.missingFormulas,
    });
    writeFileSync(output + "injection.xlsx", new Uint8Array(workbook));
  }
  expect(bytes).toEqual(readFileSync("acceptance/expected/csv/" + name));
});

// The lead checks the literal header and data value in Excel 365.
it("ES4 writes literal XLSX escape sequences for the Excel bench", async () => {
  const csv = new TextEncoder().encode("Title_x000A_\r\nDate_x0020_de");
  const source = await readFile("literal.csv", csv.buffer);
  const result = clean(source.grid(), {
    headerRow: 1,
    dataLocale: "fr-FR",
    choices: {},
    rules: defaultRules,
  });
  const bytes = exportXlsx(result, "fr", true);
  writeFileSync(output + "literal-escapes.xlsx", new Uint8Array(bytes));
  const book = await readFile("literal-escapes.xlsx", bytes);
  const values = book.grid("Données").rows.map((row) => row.cells[0]?.v);
  expect(values).toStrictEqual(["Title_x000A_", "Date_x0020_de"]);
});

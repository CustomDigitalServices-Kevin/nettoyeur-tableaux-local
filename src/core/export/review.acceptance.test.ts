import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { cases, loadGrid } from "../../test/oracles";
import { defaultRules, type Grid } from "../model";
import { inspectArchive } from "../read/archive";
import { readText } from "../read/text";
import { clean } from "../rules";
import { journal } from "./log";
import { exportXlsx } from "./xlsx";

function processGrid(grid: Grid, headerRow = 1) {
  return clean(grid, {
    rules: { ...defaultRules, removeDuplicates: true },
    choices: {},
    dataLocale: "fr-FR",
    headerRow,
  });
}

function fromText(text: string) {
  return processGrid(readText(new TextEncoder().encode(text).buffer, {}).grid());
}

it("R5 preserves an incomplete escape followed by a carriage return", () => {
  const result = fromText('Libellé\n"abc_x0041\rZ"');
  const bytes = exportXlsx(result, "fr", false);
  const book = XLSX.read(bytes, { type: "array", dense: true });
  const value = book.Sheets.Données?.["!data"]?.[1]?.[0]?.v;
  expect(value).toBe("abc_x0041\rZ");
});

it("R12 distinguishes a source at the limit from its longer escaped representation", () => {
  const result = fromText("Text\n" + "a".repeat(32760) + "_x0041_");
  expect(() => exportXlsx(result, "en", false)).toThrow(
    expect.objectContaining({ code: "escapedCells", details: ["A2"] }),
  );
});

it("R12 reports original B4 even when column A and the third row were removed", () => {
  const result = fromText("A;B\n;ok\n;ok\n;" + "a".repeat(32768));
  expect(result.output.columns).toEqual(["B"]);
  expect(result.output.rows.map((row) => row.sourceRow)).toEqual([2, 4]);
  expect(() => exportXlsx(result, "fr", false)).toThrow(
    expect.objectContaining({ code: "longCells", details: ["B4"] }),
  );
});

it("R12 keeps an offset header's source row and column", () => {
  const result = processGrid(
    {
      sheet: "Source",
      width: 1,
      firstColumn: 2,
      date1904: false,
      formulas: [],
      missingFormulas: [],
      rows: [
        { sourceRow: 5, cells: [{ t: "s", v: "X".repeat(32768) }] },
        { sourceRow: 6, cells: [{ t: "n", v: 42 }] },
      ],
    },
    5,
  );
  expect(() =>
    exportXlsx(result, "en", false, { headerRow: 5, firstColumn: 2, sheet: "Source" }),
  ).toThrow(expect.objectContaining({ code: "longCells", details: ["Source!C5"] }));
  const quoted = { headerRow: 5, firstColumn: 2, sheet: "Mes clients" };
  expect(() => exportXlsx(result, "en", false, quoted)).toThrow(
    expect.objectContaining({ code: "longCells", details: ["'Mes clients'!C5"] }),
  );
});

it("R10 A-LOG-1 retains full error, conversion and formula lists in the log", () => {
  const result = fromText("Résultat\nok");
  const errors = Array.from({ length: 10_000 }, (_, i) => ({ sourceRow: i + 2, value: "#N/A" }));
  result.flags = [
    { column: "Résultat", flag: "errorValues", count: errors.length, cells: errors },
    { column: "Montant", flag: "conversionBlocked", failing: errors },
  ];
  const missingFormulas = errors.map(({ sourceRow }) => "C" + String(sourceRow));
  const log = journal(result, "en", { missingFormulas });
  const base = Object.keys(result.counters).length + 1;
  expect(log.length).toBe(base + 30_000);
  expect(log.entry(base + 9999).slice(2, 4)).toEqual(["Résultat", 10001]);
  expect(log.entry(base + 19999).slice(2, 4)).toEqual(["Montant", 10001]);
  expect(log.entry(log.length - 1)).toContain("C10001");
});

it("R10 keeps the last reference even across more than 100 affected columns", () => {
  const result = fromText("A\nok");
  result.flags = Array.from({ length: 101 }, (_, i) => ({
    column: "Cost" + String(i),
    flag: "conversionBlocked",
    failing: [{ sourceRow: 3, value: "invalid" }],
  }));
  const log = journal(result, "en");
  expect(log.entry(log.length - 1).slice(2, 4)).toEqual(["Cost100", 3]);
});

it("A-HDR-9 lists declared and actual ranges, excluded count and advice in the log", () => {
  const result = processGrid(loadGrid("decale-dimension-courte.xlsx"), 3);
  for (const language of ["fr", "en"] as const) {
    const log = journal(result, language);
    const warning = log.entry(log.length - 1);
    expect(warning[0]).toContain("Excel");
    expect(warning[0]).toContain("B3:B4");
    expect(warning[0]).toContain("B3:C5");
    expect(warning[1]).toBe(4);
  }
});

it("A-INJ-7 lists protected CSV cells in the workbook log when enabled", () => {
  const result = processGrid(loadGrid("injection.xlsx", "Injection"));
  const bytes = exportXlsx(result, "fr", true);
  const book = XLSX.read(bytes, { type: "array", dense: true });
  const rows = book.Sheets.Journal?.["!data"] ?? [];
  const protectedRows = rows.filter((row) => String(row[0]?.v).includes("CSV"));
  expect(protectedRows).toHaveLength(12);
  expect(protectedRows.map((row) => row[3]?.v)).toEqual(expect.arrayContaining([13, 14, 15, 17]));
  const off = journal(result, "fr", { protectedCells: [] });
  expect(off.length).toBe(rows.length - 12);
});

// The lead additionally checks these identifiers with compare_xlsx_export.py and Excel.
it("A-OUT-3 checks the ZIP style table and actual cell references", async () => {
  const entry = cases.find(({ id }) => id === "dates-1900.xlsx.complet");
  if (!entry) throw Error("Missing date fixture");
  const result = clean(entry.grid(), entry.settings);
  const zip = await inspectArchive(exportXlsx(result, "fr", true));
  const styles = new TextDecoder().decode(zip.get("xl/styles.xml"));
  const sheet = new TextDecoder().decode(zip.get("xl/worksheets/sheet1.xml"));
  for (const match of styles.matchAll(/numFmtId="(\d+)"/g)) {
    const id = Number(match[1]);
    expect([0, 14, 22].includes(id) || id >= 164).toBe(true);
  }
  for (const match of styles.matchAll(/<numFmt [^>]*numFmtId="(\d+)"/g)) {
    expect(Number(match[1])).toBeGreaterThanOrEqual(164);
  }
  const block = styles.split("<cellXfs")[1]?.split("</cellXfs>")[0] ?? "";
  const ids = Array.from(block.matchAll(/numFmtId="(\d+)"/g), (match) => Number(match[1]));
  const formats = new Map(
    Array.from(sheet.matchAll(/<c r="([A-Z]+\d+)"[^>]* s="(\d+)"/g), (match) => [
      match[1],
      ids[Number(match[2])],
    ]),
  );
  expect(formats.get("D2")).toBe(14);
  expect(formats.get("F2")).toBe(22);
  for (const ref of ["D4", "E2", "E5"]) expect(formats.get(ref)).toBeGreaterThanOrEqual(164);
});

it("A-OUT-3 reports the source of a format beyond the SheetJS writer range", () => {
  const result = fromText("Time\n12:00");
  result.output.rows = Array.from({ length: 230 }, (_, i) => ({
    sourceRow: i + 2,
    cells: [{ t: "n", v: 0.5, z: 'hh:mm"' + String(i) + '"' }],
  }));
  expect(() => exportXlsx(result, "en", false)).toThrow(
    expect.objectContaining({ code: "export", details: ["xlsx", "A231"] }),
  );
});

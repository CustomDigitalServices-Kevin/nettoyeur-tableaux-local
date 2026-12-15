import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { cases, loadGrid } from "../../test/oracles";
import { CleanerError, defaultRules, type Language, type Result } from "../model";
import { limits } from "../limits";
import { clean } from "../rules";
import { dateToSerial } from "../dates/serial";
import { exportCsv } from "./csv";
import { generateM } from "./m";
import { exportXlsx, truncatedLog } from "./xlsx";
import { journal } from "./log";

function resultOf(id: string) {
  const entry = cases.find((candidate) => candidate.id === id);
  if (!entry) throw Error(id);
  return clean(entry.grid(), entry.settings);
}

function workbook(result: Result, language: Language = "fr", log = true) {
  return XLSX.read(exportXlsx(result, language, log), {
    type: "array",
    dense: true,
    cellNF: true,
    cellText: false,
    bookFiles: true,
  });
}

function sheet(book: XLSX.WorkBook, name: string) {
  const data = book.Sheets[name]?.["!data"];
  if (!data) throw Error(name);
  return data;
}

it("N05 keeps the day hidden in month and year text exports", () => {
  const grid = loadGrid("dates-1900.xlsx");
  grid.width = 1;
  const v = dateToSerial("1995-12-09");
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "Birth" }] },
    { sourceRow: 2, cells: [{ t: "n", v, z: "mm/yyyy" }] },
    { sourceRow: 3, cells: [{ t: "n", v, z: "yyyy-mm" }] },
  ];
  const result = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: { locks: { Birth: "text" } },
  });
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "Birth\r\n12/1995\r\n1995-12\r\n",
  );
  const data = sheet(workbook(result, "en", false), "Data");
  expect(data[1]?.[0]).toMatchObject({ t: "s", v: "12/1995" });
  expect(data[2]?.[0]).toMatchObject({ t: "s", v: "1995-12" });
  expect(result.flags).toContainEqual({
    column: "Birth",
    flag: "mNotEquivalent",
    reason: "mixedFormats",
  });
  const uniform = clean(
    { ...grid, rows: grid.rows.slice(0, 2) },
    {
      headerRow: 1,
      dataLocale: "fr-FR",
      rules: defaultRules,
      choices: { locks: { Birth: "text" } },
    },
  );
  expect(uniform.decisions.ColumnFormats).toEqual([{ Column: "Birth", Mask: "MM/yyyy" }]);
});

it("N05 keeps birthday years hidden in text exports and Power Query masks", () => {
  const grid = loadGrid("dates-1900.xlsx");
  grid.width = 1;
  const v = dateToSerial("1995-12-09");
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "Birthday" }] },
    { sourceRow: 2, cells: [{ t: "n", v, z: "dd/mm" }] },
    { sourceRow: 3, cells: [{ t: "n", v, z: "jj/mm" }] },
    { sourceRow: 4, cells: [{ t: "n", v, z: "mm/dd" }] },
  ];
  const result = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: { locks: { Birthday: "text" } },
  });
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "Birthday\r\n09/12\r\n09/12\r\n12/09\r\n",
  );
  const data = sheet(workbook(result, "en", false), "Data");
  expect(data[1]?.[0]).toMatchObject({ t: "s", v: "09/12" });
  expect(data[3]?.[0]).toMatchObject({ t: "s", v: "12/09" });
  const script = generateM("source.xlsx", result.decisions, "fr");
  expect(result.flags).toContainEqual({
    column: "Birthday",
    flag: "mNotEquivalent",
    reason: "mixedFormats",
  });
  const uniform = clean(
    { ...grid, rows: grid.rows.slice(0, 3) },
    {
      headerRow: 1,
      dataLocale: "fr-FR",
      rules: defaultRules,
      choices: { locks: { Birthday: "text" } },
    },
  );
  expect(uniform.decisions.ColumnFormats).toEqual([{ Column: "Birthday", Mask: "dd/MM" }]);
  expect(script).toContain('else if Text.Contains(mask, "MM") then');
});

it("N05 drops hidden seconds without rounding a text lock into tomorrow", () => {
  const grid = loadGrid("dates-1900.xlsx");
  grid.width = 1;
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "A" }] },
    { sourceRow: 2, cells: [{ t: "n", v: 46000 + 86385 / 86400, z: "yyyy-mm-dd hh:mm" }] },
    { sourceRow: 3, cells: [{ t: "n", v: 86385 / 86400, z: "hh:mm" }] },
  ];
  const result = clean(grid, {
    headerRow: 1,
    dataLocale: "fr-FR",
    rules: defaultRules,
    choices: { locks: { A: "text" } },
  });
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n2025-12-09 23:59\r\n23:59\r\n",
  );
  const data = sheet(workbook(result, "en", false), "Data");
  expect(data[1]?.[0]).toMatchObject({ t: "s", v: "2025-12-09 23:59" });
  expect(data[2]?.[0]).toMatchObject({ t: "s", v: "23:59" });
  expect(generateM("source.xlsx", result.decisions, "fr")).toContain(
    "Number.IntegerDivide(Ticks, 60000)",
  );
});

it("N01 removes Excel padding only after a successful Number lock", () => {
  for (const value of ["1,5", "abc"]) {
    const result = clean(
      {
        sheet: "Source",
        width: 1,
        rows: [
          { sourceRow: 1, cells: [{ t: "s", v: "A" }] },
          { sourceRow: 2, cells: [{ t: "n", v: 42, z: "00000" }] },
          { sourceRow: 3, cells: [{ t: "s", v: value }] },
        ],
        formulas: [],
        missingFormulas: [],
        date1904: false,
      },
      {
        headerRow: 1,
        dataLocale: "fr-FR",
        rules: defaultRules,
        choices: { locks: { A: "number" } },
      },
    );
    const cell = sheet(workbook(result, "en", false), "Data")[1]?.[0];
    expect(cell).toMatchObject({ t: "n", v: 42, z: value === "abc" ? "00000" : "General" });
    expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
  }
});

// The lead verifies HasFormula, displayed text and ListObjects.Count in Excel COM.
it("A-INJ-1 A-OUT-2 emits literal strings without formulas or table definitions", () => {
  const result = clean(loadGrid("injection.xlsx", "Injection"), {
    rules: defaultRules,
    choices: {},
    dataLocale: "fr-FR",
    headerRow: 1,
  });
  const book = workbook(result, "fr", false);
  expect(book.SheetNames).toEqual(["Données"]);
  const data = sheet(book, "Données");
  expect(data[1]?.[1]).toMatchObject({ t: "s", v: "=1+1" });
  expect(data[17]?.[1]).toMatchObject({ t: "s", v: "Date_x0020_de" });
  expect(data.flat().some((cell) => cell.f !== undefined)).toBe(false);
  const keys = (book as XLSX.WorkBook & { keys: string[] }).keys;
  expect(keys.some((file) => file.startsWith("xl/tables/"))).toBe(false);
});

it("A-FX-2 A-FX-3 A-FX-4 keeps cached results, error text and logical types", () => {
  const data = sheet(workbook(resultOf("formules.xlsx.defaut")), "Données");
  expect(data.flat().some((cell) => cell.f !== undefined)).toBe(false);
  for (const [i, v] of [20, 40].entries()) {
    expect(data[i + 1]?.[1]).toMatchObject({ t: "n", v });
    expect(data[i + 1]?.[2]).toMatchObject({ t: "s", v: i ? "#DIV/0!" : "#N/A" });
    expect(data[i + 1]?.[3]).toMatchObject({ t: "b", v: i === 0 });
  }
});

// The lead additionally checks formats, types and the log in Excel.
for (const entry of cases.filter(({ fixture }) => fixture.startsWith("export-crm-"))) {
  it("A-CRM-1 reads back values, column names, types and counters for " + entry.id, () => {
    const result = clean(entry.grid(), entry.settings);
    const book = workbook(result);
    const data = sheet(book, "Données");
    expect(data[0]?.map((cell) => cell.v)).toEqual(entry.expected.output.columns);
    expect(data).toHaveLength(entry.expected.output.rows.length + 1);
    entry.expected.output.rows.forEach(({ cells }, r) => {
      cells.forEach((cell, c) => {
        const actual = data[r + 1]?.[c];
        if (!cell) expect(actual).toBeUndefined();
        else if (cell.t === "d") {
          expect(actual).toMatchObject({ t: "n", z: "m/d/yy", v: dateToSerial(cell.v) });
        } else expect(actual).toMatchObject(cell);
      });
    });
    const log = sheet(book, "Journal");
    const keys = Object.keys(result.counters);
    for (const [name, count] of Object.entries(entry.expected.counters)) {
      expect(log[keys.indexOf(name) + 1]?.[1]?.v, name).toBe(count);
    }
  });
}

// The lead checks the displayed fictitious day, times and duration in Excel.
it("A-DAT-3 A-DAT-5 A-DAT-6 preserves serials, formats and hours in XLSX", () => {
  const data = sheet(workbook(resultOf("dates-1900.xlsx.complet")), "Données");
  [0.5, 0.25, 0.75, 1.5].forEach((v, i) => {
    expect(data[i + 1]?.[4]).toMatchObject({ t: "n", v, z: i === 3 ? "[h]:mm" : "hh:mm" });
    expect(data[i + 1]?.[3]).toMatchObject({
      t: "n",
      v: [45750, 59, 60, 61][i],
      z: i === 2 ? "dd/mm/yyyy" : "m/d/yy",
    });
  });
  expect(data[1]?.[5]).toMatchObject({ t: "n", v: 45750.75, z: "m/d/yy h:mm" });
});

it("A-I18N-1 localizes the log and sheet names independently of source culture", () => {
  const result = resultOf("doublons.xlsx.complet");
  const fr = workbook(result);
  const en = workbook(result, "en");
  expect(fr.SheetNames).toEqual(["Données", "Journal"]);
  expect(en.SheetNames).toEqual(["Data", "Log"]);
  expect(sheet(en, "Data")).toEqual(sheet(fr, "Données"));
  expect(sheet(fr, "Journal")[1]?.[0]?.v).toBe("Lignes vides retirées");
  expect(sheet(en, "Log")[1]?.[0]?.v).toBe("Empty rows removed");
  expect(
    sheet(en, "Log")
      .flat()
      .some((cell) => cell.v === "Duplicate"),
  ).toBe(true);
});

// The lead checks the last row in a full-size workbook. The same row writer is indexed here.
it("A-LOG-1 reserves the last possible row only when the log exceeds the Excel limit", () => {
  const result = resultOf("formules.xlsx.defaut");
  const extra = limits.rows - journal(result, "fr").length;
  result.removedRows = Array<Result["removedRows"][number]>(extra).fill({
    sourceRow: 2,
    reason: "emptyRow",
  });
  expect(truncatedLog(result)).toBe(0);
  expect(journal(result, "fr").entry(limits.rows - 1)[0]).toBe("Erreurs conservées en texte");
  result.removedRows.push({ sourceRow: 3, reason: "duplicate", duplicateOf: 2 });
  expect(truncatedLog(result)).toBe(2);
  const log = journal(result, "fr");
  expect(log.length).toBe(limits.rows);
  expect(log.entry(limits.rows - 1)).toEqual(["2 entrées non listées"]);
  expect(journal(result, "en").entry(limits.rows - 1)).toEqual(["2 unlisted entries"]);
  expect(() => log.entry(limits.rows + 1)).toThrow(CleanerError);
});

it("A-LOG-2 permits 32767 characters and reports every oversized cell before XLSX writing", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  const text = "a".repeat(32767);
  result.output.columns[0] = text;
  expect(sheet(workbook(result), "Données")[0]?.[0]?.v).toEqual(text);
  result.output.columns[0] = text + "b";
  result.output.rows.push({ sourceRow: 4, cells: [null, { t: "s", v: text + "c" }] });
  try {
    exportXlsx(result, "en", false);
    throw Error("Oversized workbook");
  } catch (error) {
    expect(error).toBeInstanceOf(CleanerError);
    expect(error).toMatchObject({ code: "longCells", details: ["A1", "B4"] });
  }
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toContain(text + "c");
});

it("rejects out-of-range sheet dimensions and keeps seconds across row batches", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  result.output.rows = Array<Result["output"]["rows"][number]>(1024).fill({
    sourceRow: 3,
    cells: [null, { t: "d", v: "2025-01-01T12:30:01" }],
  });
  expect(sheet(workbook(result), "Données")[1024]?.[1]).toMatchObject({
    z: "m/d/yy h:mm",
    v: dateToSerial("2025-01-01T12:30:01"),
  });
  result.output.rows.length = limits.rows;
  expect(() => exportXlsx(result, "en", false)).toThrow("dimensions");
  result.output.rows = [];
  result.output.columns.length = limits.columns + 1;
  expect(() => exportXlsx(result, "fr", false)).toThrow("dimensions");
});

it("SEC-004 lists 100 of 10,000 hidden rows and one localized summary per flag type", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  result.flags = Array.from({ length: 10_000 }, (_, i) => ({
    column: null,
    flag: "hiddenRow",
    sourceRow: i + 2,
  }));
  result.flags.push({ column: "Cost", flag: "mixedColumn" });
  const start = 1 + Object.keys(result.counters).length + result.removedRows.length;
  const fr = sheet(workbook(result), "Journal");
  expect(fr).toHaveLength(start + 102);
  expect(fr[start + 99]?.[3]?.v).toBe(101);
  expect(fr[start + 100]?.[2]?.v).toBe("Cost");
  expect(fr.at(-1)?.[0]?.v).toContain("et 9900 autres");
  const en = journal(result, "en");
  expect(en.entry(en.length - 1)[0]).toContain("and 9900 more");
});

// The lead verifies the same literal strings using Excel 365.
it("ES4 preserves literal _xHHHH_ strings in data, headers and journal", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  const column = "Title_x000A_";
  result.output.columns = [column];
  result.output.rows = [{ sourceRow: 4, cells: [{ t: "s", v: "Date_x0020_de" }] }];
  result.flags = [{ column, flag: "mixedColumn" }];
  const book = workbook(result);
  expect(sheet(book, "Données")[0]?.[0]?.v).toBe(column);
  expect(sheet(book, "Données")[1]?.[0]?.v).toBe("Date_x0020_de");
  expect(sheet(book, "Journal").at(-1)?.[2]?.v).toBe(column);
  expect(result.output.columns[0]).toBe(column);
});

it("A-LOG-2 reports the source row of a long cell after row removal", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  result.output.rows = [{ sourceRow: 89, cells: [{ t: "s", v: "a".repeat(32768) }] }];
  expect(() => exportXlsx(result, "fr", false)).toThrow(
    expect.objectContaining({ code: "longCells", details: ["A89"] }),
  );
});

it("ES14 reports an invalid journal row or date with export context", () => {
  const result = resultOf("dates-1904.xlsx.defaut");
  const log = journal(result, "en");
  expect(() => log.entry(log.length)).toThrow(
    expect.objectContaining({ code: "export", details: ["xlsx", "Log!A"] }),
  );
  result.output.columns = ["Birth"];
  result.output.rows = [{ sourceRow: 5, cells: [{ t: "d", v: "invalid" }] }];
  expect(() => exportXlsx(result, "en", false)).toThrow(
    expect.objectContaining({ code: "export", details: ["xlsx", "Birth"] }),
  );
  result.output.rows = [{ sourceRow: 5, cells: [{ t: "n", v: Infinity }] }];
  expect(() => exportXlsx(result, "en", false)).toThrow(
    expect.objectContaining({ code: "export", details: ["xlsx", "Birth"] }),
  );
});

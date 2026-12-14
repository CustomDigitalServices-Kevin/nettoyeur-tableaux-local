import { expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { limits } from "../limits";
import { readFile } from "./index";
import { scanWorksheet, worksheetFiles } from "./worksheet";

// Keep SheetJS behavior but make parser calls observable even on immutable ESM namespaces.
vi.mock("xlsx", async (importOriginal) => {
  const actual = await importOriginal<typeof XLSX>();
  return { ...actual, read: vi.fn(actual.read) };
});

function xml(text: string) {
  return new TextEncoder().encode(text);
}

it("SEC-003 handles 50,000 unclosed cells in under one second", () => {
  const malformed = xml("<row>" + "<c>".repeat(50000) + "<f>");
  const start = performance.now();
  expect(() => scanWorksheet(malformed)).toThrow("corrupt");
  expect(performance.now() - start).toBeLessThan(1000);
});

it("ES9 finds a missing cache in an implicit column after a named cell", () => {
  const row = '<row r="2"><c r="B2"/><c><f>1</f></c><c><f>0</f><v>0</v></c></row>';
  expect([...scanWorksheet(xml(row)).missing]).toEqual(["C2"]);
});

it("ES9 rejects a missing relationship despite an available default worksheet", () => {
  const entries = new Map([
    ["xl/workbook.xml", xml('<sheets><sheet r:id="rId3"/></sheets>')],
    ["xl/_rels/workbook.xml.rels", xml('<Relationship Id="rId1" Target="sheet1.xml"/>')],
    ["xl/worksheets/sheet1.xml", xml("<row/>")],
  ]);
  expect(() => worksheetFiles(entries, ["Data"])).toThrow("corrupt");
});

function workbook() {
  const file = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(file, XLSX.utils.aoa_to_sheet([["Title"], [1]]), "Valid");
  XLSX.utils.book_append_sheet(file, {}, "Empty");
  XLSX.utils.book_append_sheet(file, { "!ref": "A1:XFD125", A125: { t: "n", v: 1 } }, "Large");
  return XLSX.write(file, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

it("SEC-005 ES5 checks the selected XML budget before asking SheetJS for that sheet", async () => {
  const data = workbook();
  const parser = vi.mocked(XLSX.read).mockClear();
  const file = await readFile("sheets.xlsx", data);
  expect(parser.mock.calls[0]?.[1]).toMatchObject({ bookSheets: true });
  expect(() => file.grid("Large")).toThrow("cells");
  expect(parser).toHaveBeenCalledTimes(1);
  expect(file.grid("Valid").rows).toHaveLength(2);
  expect(parser.mock.calls[1]?.[1]).toMatchObject({ sheets: "Valid", sheetRows: limits.rows });
});

it("ES5 preserves allocation failures when looking up sheets", async () => {
  const data = workbook();
  // Simulate the allocation error without exhausting the test runner.
  vi.mocked(XLSX.read).mockImplementationOnce(() => {
    throw new RangeError("Array buffer allocation failed");
  });
  await expect(readFile("sheets.xlsx", data)).rejects.toMatchObject({ code: "memory" });
});

it("ES15 offers a different sheet when a selected worksheet has no values", async () => {
  const file = await readFile("sheets.xlsx", workbook());
  expect(() => file.grid("Empty")).toThrow("sheet");
  expect(file.grid("Valid").width).toBe(1);
});

it.each(['"closed"extra', '"unfinished'])("ES10 locates a bad CSV field %s", async (bad) => {
  const bytes = xml('sep=;\r\nA;B\r\n"first\nnext";2\r\nbad;' + bad);
  await expect(readFile("test.csv", bytes.buffer)).rejects.toMatchObject({
    code: "corrupt",
    details: ["5", "bad;" + bad],
  });
});

it.each(["utf-16le", "utf-16be"] as const)("ES11 suggests BOM-less %s", async (encoding) => {
  const bytes = Buffer.from("A;B\n1;2", "utf16le");
  if (encoding === "utf-16be") bytes.swap16();
  const data = Uint8Array.from(bytes).buffer;
  await expect(readFile("test.txt", data)).rejects.toMatchObject({
    code: "encoding",
    details: [encoding],
  });
  expect((await readFile("test.txt", data, { encoding })).grid().width).toBe(2);
});

it("ES11 reports the first invalid UTF-8 byte line even on a manual ANSI retry", async () => {
  const data = Uint8Array.from(Buffer.from("A;B\r\nx;y\rC;é\nè;ç", "latin1")).buffer;
  for (const options of [{}, { encoding: "windows-1252" as const }]) {
    expect((await readFile("file.csv", data, options)).grid().invalidLine).toBe(3);
  }
});

it("A-ERR-4 reports actual raw sizes and rectangular counts for display", async () => {
  const data = new ArrayBuffer(limits.size + 1);
  await expect(readFile("file.csv", data)).rejects.toMatchObject({
    code: "size",
    details: [String(data.byteLength)],
  });
  const sparse = xml(";".repeat(999) + "\n".repeat(2001));
  await expect(readFile("file.csv", sparse.buffer)).rejects.toMatchObject({
    code: "cells",
    details: ["2001000"],
  });
});

it("ES3 separates unexpected parser faults from malformed files", async () => {
  const data = workbook();
  // Isolate unexpected programming errors from ordinary SheetJS parse errors.
  for (const [failure, code] of [
    [new TypeError("parser fault"), "internal"],
    [new Error("malformed file"), "corrupt"],
    [new Error("out of memory"), "memory"],
  ] as const) {
    vi.mocked(XLSX.read).mockImplementationOnce(() => {
      throw failure;
    });
    await expect(readFile("sheets.xlsx", data)).rejects.toMatchObject({ code });
  }
});

it("ES9 handles namespaced sheet cells and absolute relationship targets", () => {
  const entries = new Map([
    ["xl/workbook.xml", xml('<sheets><sheet r:id="rId3"/></sheets>')],
    ["xl/_rels/workbook.xml.rels", xml('<Relationship Id="rId3" Target="/xl/custom.xml"/>')],
  ]);
  const source = xml("<row/>");
  entries.set("xl/custom.xml", source);
  expect(worksheetFiles(entries, ["Data"]).get("Data")).toBe(source);
  const cells = scanWorksheet(xml('<x:row><x:c t="e"><x:v>#N/A</x:v></x:c></x:row>'));
  expect(cells.errors.get("A1")).toBe("#N/A");
  for (const text of [
    "<row><c",
    "<row><c>",
    "<row></c>",
    '<row r="1048577"><c/>',
    '<dimension ref="B4:A1"/>',
    '<hyperlink ref="invalid"/>',
    '<row><c t="str"><v>&#x110000;</v></c></row>',
  ]) {
    expect(() => scanWorksheet(xml(text))).toThrow();
  }
});

it("R1 counts values only, excluding typed blanks and placeholders", () => {
  const cells = '<c t="str"><v/></c><c t="z"><v>1</v></c><c t="s"><v>0</v></c>';
  const scan = scanWorksheet(xml("<row>" + cells + "</row>"));
  expect(scan.expected).toBe(1);
  expect(scan.range).toEqual({ s: { c: 2, r: 0 }, e: { c: 2, r: 0 } });
});

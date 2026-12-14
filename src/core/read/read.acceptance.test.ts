import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readFile } from "./index";
import { limits } from "../limits";

function bytes(name: string) {
  return Uint8Array.from(readFileSync("acceptance/fixtures/" + name)).buffer;
}

function open(name: string) {
  return readFile(name, bytes(name));
}

function encode(text: string) {
  return new TextEncoder().encode(text).buffer;
}

it("checks fixture bytes against the signed-off checksums", () => {
  const sums = readFileSync("acceptance/fixtures/SHA256SUMS", "utf8");
  for (const line of sums.split(/\r?\n/).filter(Boolean)) {
    const hash = createHash("sha256")
      .update(new Uint8Array(bytes(line.slice(66))))
      .digest("hex");
    expect(hash).toEqual(line.slice(0, 64));
  }
});

it("A-ERR-0 accepts XLSX, CSV and TXT case insensitively", async () => {
  expect((await readFile("a.XlSX", bytes("decale.xlsx"))).sheets).toEqual(["Decale"]);
  expect((await readFile("a.CSV", encode("1,2"))).grid().width).toBe(2);
  expect((await readFile("a.txt", encode("1|2"))).grid().separator).toBe("|");
});

it.each(["xls", "xlsm", "xlsb", "ods", "zip", "csv.exe", ""])(
  "A-ERR-3 refuses extension %s",
  async (format) => {
    await expect(readFile("file." + format, encode("a"))).rejects.toThrow("unsupported");
  },
);

it("A-ERR-1 recognizes password-protected workbooks", async () => {
  await expect(open("chiffre.xlsx")).rejects.toThrow("encrypted");
});

it.each(["xlsx-tronque.xlsx", "pas-un-classeur.xlsx", "csv-binaire-corrompu.csv"])(
  "A-ERR-2 reports %s and accepts the next file",
  async (name) => {
    await expect(open(name)).rejects.toThrow("corrupt");
    expect((await open("decale.xlsx")).grid().width).toBe(2);
  },
);

it("A-ERR-4 rejects large files and text exceeding the rectangular cell budget", async () => {
  await expect(readFile("a.csv", new ArrayBuffer(limits.size + 1))).rejects.toThrow("size");
  const text = "a" + ";".repeat(999) + "\n".repeat(Math.ceil(limits.cells / 1000) + 2);
  await expect(readFile("a.csv", encode(text))).rejects.toThrow("cells");
  await expect(readFile("a.csv", encode(",".repeat(limits.columns)))).rejects.toThrow("dimensions");
});

function patchSize(size: number) {
  const buffer = bytes("decale.xlsx");
  const view = new DataView(buffer);
  const index = view.getUint32(buffer.byteLength - 6, true);
  const local = view.getUint32(index + 42, true);
  view.setUint32(index + 24, size, true);
  view.setUint32(local + 22, size, true);
  return buffer;
}

it("A-ERR-4 checks ZIP sizes and ratios before attempting decompression", async () => {
  await expect(readFile("x.xlsx", patchSize(limits.expanded + 1))).rejects.toThrow("expanded");
  await expect(readFile("x.xlsx", patchSize(limits.expanded))).rejects.toThrow("ratio");
  await expect(readFile("x.xlsx", encode("x"))).rejects.toThrow("corrupt");
});

it("A-FX-1 requires a choice for multiple sheets and reads cached formula results", async () => {
  const book = await open("formules.xlsx");
  expect(book.sheets).toEqual(["Formules", "Annexe"]);
  expect(() => book.grid()).toThrow("sheet");
  expect(() => book.grid("renamed")).toThrow("sheet");
  const grid = book.grid("Formules");
  expect(grid.formulas).toContain("B2");
  expect(grid.missingFormulas).toEqual([]);
  expect(grid.rows[1]?.cells[1]).toMatchObject({ t: "n", v: 20, z: "0" });
  expect(grid.rows[1]?.cells[2]).toMatchObject({ t: "e", v: "#N/A" });
  expect(grid.rows[2]?.cells[3]).toMatchObject({ t: "b", v: false });
});

it("A-FX-6 distinguishes missing caches from a real zero in the same sheet", async () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Missing", "Zero"],
    [1, 2],
  ]);
  sheet.A2 = { t: "z", f: "A1+1" };
  sheet.B2 = { t: "n", f: "1-1", v: 0 };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Sheet");
  const data = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const grid = (await readFile("example.xlsx", data)).grid();
  expect(grid.missingFormulas).toEqual(["A2"]);
  expect(grid.formulas).toEqual(["A2", "B2"]);
  expect(grid.rows[1]?.cells[0]).toBeNull();
  expect(grid.rows[1]?.cells[1]).toMatchObject({ t: "n", v: 0 });
});

it("A-HDR-8 respects the left and top bounds, ignoring trailing unoccupied rows", async () => {
  const offset = (await open("decale.xlsx")).grid();
  expect(offset.rows.map((row) => row.sourceRow)).toEqual([3, 4, 5]);
  expect(offset.rows[0]?.cells.map((cell) => cell?.v)).toEqual(["Code", "Nom"]);
  const expanded = (await open("decale-dimension-fausse.xlsx")).grid();
  expect(expanded.rows).toHaveLength(5);
  expect(expanded.width).toBe(5);
  expect(expanded.rows[2]?.cells.map((cell) => cell?.v ?? null)).toEqual([
    null,
    "Code",
    "Nom",
    null,
    null,
  ]);
});

it("A-DAT-10 reads the underlying serial with its format and no displayed text", async () => {
  const cell = (await open("dates-1900.xlsx")).grid().rows[1]?.cells[3];
  expect(cell).toEqual({ t: "n", v: 45750, z: "m/d/yy" });
});

it("A-CRM-4 offers Windows-1252 only after strict UTF-8 fails", async () => {
  const name = "export-crm-fictif-ansi.csv";
  await expect(readFile(name, bytes(name), { encoding: "utf-8" })).rejects.toThrow("encoding");
  expect((await open(name)).grid()).toMatchObject({ encoding: "windows-1252", fallback: true });
  const grid = (await readFile(name, bytes(name), { encoding: "windows-1252" })).grid();
  expect(grid.fallback).toBe(false);
  expect(grid.rows[2]?.cells[4]?.v).toBe("Date de création");
  const marked = grid.rows.filter((r) => r.cells.some((c) => String(c?.v).includes("?")));
  expect(marked.map((r) => r.sourceRow)).toEqual([5, 6]);
});

it("A-CSV-1 parses sep=, escaped quotes, CRLF and ragged records", async () => {
  const grid = (await open("csv-cas-limites-utf8.csv")).grid();
  expect(grid).toMatchObject({ separator: ";", skippedLines: 1, width: 6 });
  expect(grid.rows.map((row) => row.fields)).toEqual([4, 4, 4, 6, 2]);
  expect(grid.rows[1]?.cells.map((c) => c?.v ?? null)).toEqual([
    "01000",
    'Café "Le Zinc"',
    "1 234,56",
    "ligne 1\r\nligne 2",
    null,
    null,
  ]);
  expect(grid.rows[3]?.cells[5]?.v).toBe("champs");
  expect(grid.rows[4]?.cells.slice(2)).toEqual([null, null, null, null]);
});

it("A-CSV-2 reads identical records across three encodings", async () => {
  const plain = (await open("csv-cas-limites-utf8.csv")).grid();
  const bom = (await open("csv-cas-limites-utf8-bom.csv")).grid();
  const ansi = (await open("csv-cas-limites-1252.csv")).grid();
  expect(plain.bom).toBe(false);
  expect(bom.bom).toBe(true);
  expect(bom.rows).toEqual(plain.rows);
  expect(ansi.rows).toEqual(plain.rows);
});

it("A-CSV-3 and A-CSV-4 distinguish quoted and shifted fields", async () => {
  const aligned = (await open("csv-virgule-en.csv")).grid();
  expect(aligned.separator).toBe(",");
  expect(aligned.rows[1]?.cells[1]?.v).toBe("Smith, John");
  expect(aligned.rows[3]?.cells[2]).toEqual({ t: "s", v: "1,234.56" });
  expect(aligned.rows[3]?.cells[4]?.v).toBe("extra");
  const shifted = (await open("csv-virgule-en-decale.csv")).grid();
  expect(shifted.rows[3]?.cells.slice(2).map((c) => c?.v)).toEqual(["1", "234.56", "05/06/2025"]);
});

it("A-CSV-5 recognizes UTF-16 BOMs, tab and explicit separator changes", async () => {
  const grid = (await open("csv-utf16le-bom.txt")).grid();
  expect(grid).toMatchObject({ encoding: "utf-16le", separator: "\t", bom: true });
  expect(grid.rows[1]?.cells[0]?.v).toBe("01000");
  const data = Uint8Array.of(254, 255, 0, 65, 0, 124, 0, 66).buffer;
  expect((await readFile("a.txt", data)).grid().encoding).toBe("utf-16be");
  expect((await readFile("a.txt", data, { separator: ";" })).grid().width).toBe(1);
});

it("A-CSV-6 reports empty files, including blank lines and lone BOMs", async () => {
  await expect(open("csv-vide.csv")).rejects.toThrow("empty");
  await expect(readFile("a.csv", encode("\uFEFF\r\n"))).rejects.toThrow("empty");
});

it.each(['a;"incomplete', '"closed"extra'])("rejects malformed quoted input %s", async (value) => {
  await expect(readFile("x.csv", encode(value))).rejects.toThrow("corrupt");
});

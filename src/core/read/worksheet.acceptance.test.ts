import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readFile } from "./index";
import { inspectArchive } from "./archive";
import { worksheetFiles } from "./worksheet";

// Repack controlled changes to the XML while keeping the other workbook parts intact.
function pack(entries: Map<string, Uint8Array>) {
  const local: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  let length = 0;
  for (const [path, content] of entries) {
    const name = Buffer.from(path);
    const record = Buffer.alloc(30);
    record.writeUInt32LE(0x04034b50);
    record.writeUInt16LE(20, 4);
    record.writeUInt32LE(crc32(content), 14);
    record.writeUInt32LE(content.length, 18);
    record.writeUInt32LE(content.length, 22);
    record.writeUInt16LE(name.length, 26);
    local.push(record, name, content);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    central.writeUInt32LE(offset, 42);
    record.copy(central, 6, 4);
    directory.push(central, name);
    offset += 30 + name.length + content.length;
    length += 46 + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(length, 12);
  end.writeUInt32LE(offset, 16);
  return Uint8Array.from(Buffer.concat([...local, ...directory, end])).buffer;
}

async function parts(second = false) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Bernard"]]), "Clients");
  if (second) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Alice"]]), "Archives");
  const data = XLSX.write(book, { type: "array", bookType: "xlsx", bookSST: true }) as ArrayBuffer;
  return inspectArchive(data);
}

async function workbook(rows: string, dimension = "", extra = "") {
  const entries = await parts();
  const range = dimension ? '<dimension ref="' + dimension + '"/>' : "";
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const data = "<sheetData>" + rows + "</sheetData>";
  const sheet = "<worksheet " + ns + ">" + range + data + extra + "</worksheet>";
  entries.set("xl/worksheets/sheet1.xml", Buffer.from(sheet));
  return readFile("file.xlsx", pack(entries));
}

it("R1 rejects a missing second relation before Clients can fall back to Bernard", async () => {
  const entries = await parts(true);
  const path = "xl/_rels/workbook.xml.rels";
  const xml = new TextDecoder().decode(entries.get(path));
  const rels = xml
    .replace(/<Relationship [^<>]*sheet2\.xml[^<>]*>/, "")
    .replace("sheet1.xml", "sheet2.xml");
  expect(rels).not.toContain("sheet1.xml");
  expect(rels.match(/sheet2\.xml/g)).toHaveLength(1);
  entries.set(path, Buffer.from(rels));
  await expect(readFile("book.xlsx", pack(entries))).rejects.toMatchObject({
    code: "corrupt",
    details: ["Archives", "relation", "xlsx"],
  });
});

it("R1 rejects a prefixed sheet relation that SheetJS ignores", async () => {
  const entries = await parts(true);
  const path = "xl/_rels/workbook.xml.rels";
  const xml = new TextDecoder().decode(entries.get(path));
  const ns = 'xmlns:p="http://schemas.openxmlformats.org/package/2006/relationships"';
  const rels = xml.replace(
    /<Relationship ([^<>]*sheet2\.xml[^<>]*)>/,
    "<p:Relationship " + ns + " $1>",
  );
  expect(rels).toContain("<p:Relationship");
  entries.set(path, Buffer.from(rels));
  await expect(readFile("book.xlsx", pack(entries))).rejects.toMatchObject({
    code: "corrupt",
    details: ["Archives", "relation", "xlsx"],
  });
});

it("R1 detects a value dropped at a newline after the opening c", async () => {
  const header = '<row r="1"><c t="str"><v>Produit</v></c><c t="str"><v>Prix</v></c></row>';
  const data = '<row r="2"><c r="A2"><v>12</v></c><c\n r="B2"><v>99</v></c></row>';
  const book = await workbook(header + data, "A1:B2");
  expect(() => book.grid()).toThrow(
    expect.objectContaining({ code: "corrupt", details: ["Clients", "4 / 3", "xlsx"] }),
  );
});

it("R1 rejects a missing SheetJS result after an invalid shared string index", async () => {
  const rows =
    '<row r="1"><c r="A1"><v>12</v></c></row><row r="2"><c r="A2" t="s"><v>7</v></c></row>';
  const book = await workbook(rows, "A1:A2");
  expect(() => book.grid()).toThrow(
    expect.objectContaining({ code: "corrupt", details: ["Clients", "sheet", "xlsx"] }),
  );
});

it("R1 ignores empty v, style, comment and hyperlink cells but counts inline strings", async () => {
  const row =
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c>' +
    '<c r="B1"><v/></c><c r="C1" s="1"/><c r="D1"><v>0</v></c></row>';
  const links = '<hyperlinks><hyperlink ref="B1" location="D1"/></hyperlinks>';
  const book = await workbook(row, "A1:D1", links);
  expect(book.grid().rows[0]?.cells.map((c) => c?.v)).toEqual(["Name", undefined, undefined, 0]);
  const annotated = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([[1, null, 2]]);
  sheet.B1 = { t: "z", c: [{ a: "Note", t: "No value" }] };
  XLSX.utils.book_append_sheet(annotated, sheet, "Data");
  const data = XLSX.write(annotated, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  expect((await readFile("file.xlsx", data)).grid().rows[0]?.cells[1]).toBeNull();
});

it("R2 maps an uncached formula with spaces around the address separator to C2", async () => {
  const header = '<row r="1"><c><v>1</v></c><c><v>2</v></c><c><v>3</v></c></row>';
  const data = '<row r="2"><c r="A2"><v>42</v></c><c r = "C2"><f>1+1</f></c></row>';
  const grid = (await workbook(header + data, "A1:C2")).grid();
  expect(grid.missingFormulas).toStrictEqual(["C2"]);
  expect(grid.rows[1]?.cells[2]).toBeNull();
});

it("R3 checks hyperlink expansion A1:ALL2001 before parsing the sheet", async () => {
  const rows = '<row r="1"><c r="A1"><v>1</v></c></row>';
  const links = '<hyperlinks><hyperlink ref="A1:ALL2001" location="A1"/></hyperlinks>';
  const book = await workbook(rows, "", links);
  expect(() => book.grid()).toThrow("cells");
});

it("R4 decodes formula text once, including XML entities and spreadsheet escapes", async () => {
  const row =
    '<row r="2"><c r="A2" t="str"><f>"&amp;lt;"</f><v>&amp;lt;</v></c>' +
    '<c r="B2" t="str"><f>"A"</f><v>_x005F_x0041_</v></c>' +
    '<c r="C2" t="str"><f>"é"</f><v>&#233;&#x20;&#39;&quot;&gt;&apos;</v></c></row>';
  const book = await workbook(row, "A2:C2");
  const values = book.grid().rows[0]?.cells.map((cell) => cell?.v);
  expect(values).toEqual(["&lt;", "_x0041_", "é '\">'"]);
});

it.each(["", "B3", "C5", "A1:A1"])("A-HDR-9 derives bounds for dimension %s", async (ref) => {
  const rows = '<row r="3"><c r="B3"><v>1</v></c></row><row r="5"><c r="C5"><v>2</v></c></row>';
  const grid = (await workbook(rows, ref)).grid();
  expect(grid).toMatchObject({ firstColumn: 1, width: 2 });
  expect(grid.rows.map((row) => row.sourceRow)).toEqual([3, 4, 5]);
  expect(grid.outsideDimension).toBeUndefined();
});

// The lead checked Power Query's actual data ranges for all three fixtures.
it.each([
  ["a1", "B3:C5", 1, 2, 3],
  ["fausse", "A1:E9", 0, 5, 5],
  ["courte", "B3:B4", 1, 1, 2],
] as const)("A-HDR-8 A-HDR-9 reads the measured Power Query range for %s", async (...args) => {
  const [name, ref, firstColumn, width, height] = args;
  const path = "acceptance/fixtures/decale-dimension-" + name + ".xlsx";
  const data = Uint8Array.from(readFileSync(path)).buffer;
  for (const nodim of [false, true]) {
    const sheet = XLSX.read(data, { type: "array", nodim }).Sheets.Decale;
    expect(sheet?.["!ref"]).toBe(nodim ? "A1:C5" : ref);
  }
  const grid = (await readFile("file.xlsx", data)).grid();
  expect(grid).toMatchObject({ firstColumn, width });
  expect(grid.rows).toHaveLength(height);
  if (name === "courte") {
    expect(grid.outsideDimension).toStrictEqual({
      declaredRange: "B3:B4",
      cellsRange: "B3:C5",
      cellsOutside: 4,
    });
  } else expect(grid.outsideDimension).toBeUndefined();
});

it("CE4 refuses a cached value split by CDATA instead of keeping its first part", async () => {
  const row = '<row r="1"><c r="A1" t="str"><f>"Paris"</f><v>Par<![CDATA[is]]></v></c></row>';
  await expect(workbook(row).then((book) => book.grid())).rejects.toMatchObject({
    code: "unsupported",
  });
  const numeric = '<row r="1"><c r="A1"><v>1<![CDATA[2]]></v></c></row>';
  await expect(workbook(numeric).then((book) => book.grid())).rejects.toMatchObject({
    code: "unsupported",
  });
});

it("REV4 reads the r:id attribute, not text inside the sheet name", async () => {
  const entries = await parts(true);
  const path = "xl/workbook.xml";
  const xml = new TextDecoder().decode(entries.get(path));
  const name = "Clients id='rId2' FR";
  entries.set(path, Buffer.from(xml.replace('name="Clients"', 'name="' + name + '"')));
  const files = worksheetFiles(entries, [name, "Archives"]);
  expect(files.get(name)).toBe(entries.get("xl/worksheets/sheet1.xml"));
  expect(files.get("Archives")).toBe(entries.get("xl/worksheets/sheet2.xml"));
});

it("REV4 treats an empty cached string as an empty result, not a missing one", async () => {
  const row =
    '<row r="1"><c r="A1"><v>0</v></c>' +
    '<c r="B1" t="str"><f>IF(A1=0,"","Payé")</f><v></v></c></row>';
  const grid = (await workbook(row, "A1:B1")).grid();
  expect(grid.missingFormulas).toEqual([]);
  expect(grid.formulas).toEqual(["B1"]);
  expect(grid.rows[0]?.cells[1]).toBeNull();
});

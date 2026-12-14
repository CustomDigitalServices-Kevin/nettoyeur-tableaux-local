import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readFile } from "./index";
import { inspectArchive } from "./archive";
import { clean } from "../rules";
import { defaultRules } from "../model";

function generated(sheet: XLSX.WorkSheet) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet");
  const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return readFile("generated.xlsx", buffer);
}

it("A-HDR-8 A-FX-2 maps formula addresses back to the original sheet beyond Z", async () => {
  const book = await generated({
    "!ref": "AB5:AB6",
    AB5: { t: "s", v: "Double" },
    AB6: { t: "n", v: 4, f: "2*2", z: "0" },
  });
  const result = clean(book.grid(), {
    rules: defaultRules,
    choices: {},
    headerRow: 5,
    dataLocale: "fr-FR",
  });
  expect(result.profile.Double?.note).toBe("formule, format 0 : pas un code");
  expect(result.output.rows).toEqual([{ sourceRow: 6, cells: [{ t: "n", v: 4 }] }]);
});

it("A-ERR-4 bounds the selected grid and handles empty sheets", async () => {
  const sparse = await generated({
    "!ref": "A1:XFD125",
    A1: { t: "s", v: "Title" },
    A125: { t: "n", v: 1 },
  });
  expect(() => sparse.grid()).toThrow("cells");
  const empty = await generated({});
  expect(() => empty.grid()).toThrow("empty");
});

function archive() {
  const data = Uint8Array.from(readFileSync("acceptance/fixtures/decale.xlsx")).buffer;
  const view = new DataView(data);
  const index = view.getUint32(data.byteLength - 6, true);
  const local = view.getUint32(index + 42, true);
  return { data, view, index, local };
}

it("A-ERR-1 A-ERR-2 checks encryption flags and rejects conflicting ZIP metadata", async () => {
  const { data, view, index } = archive();
  view.setUint16(index + 8, 1, true);
  await expect(inspectArchive(data)).rejects.toThrow("encrypted");
  for (const offset of [0, 20, 24, 42]) {
    const file = archive();
    const pos = file.index + offset;
    file.view.setUint32(pos, file.view.getUint32(pos, true) + 1, true);
    await expect(readFile("bad.xlsx", file.data)).rejects.toThrow("corrupt");
  }
});

it("A-ERR-2 A-ERR-4 rejects unbounded extra fields and split archives", async () => {
  const { data, local, view } = archive();
  const extra = local + 30 + view.getUint16(local + 26, true);
  view.setUint16(local + 28, 4, true);
  view.setUint16(extra, 1, true);
  await expect(inspectArchive(data)).rejects.toThrow("corrupt");
  const split = archive();
  split.view.setUint16(split.data.byteLength - 18, 1, true);
  await expect(inspectArchive(split.data)).rejects.toThrow("corrupt");
});

it("A-CSV-1 A-CSV-5 handles a final empty field, newlines and strict BOM decoding", async () => {
  const data = new TextEncoder().encode('sep=|\rA|B|C\r"a"|"b"|').buffer;
  const grid = (await readFile("pipe.txt", data)).grid();
  expect(grid.rows[1]?.cells).toEqual([{ t: "s", v: "a" }, { t: "s", v: "b" }, null]);
  const invalid = Uint8Array.of(0xff, 0xfe, 0x41).buffer;
  await expect(readFile("bad.txt", invalid)).rejects.toThrow("encoding");
});

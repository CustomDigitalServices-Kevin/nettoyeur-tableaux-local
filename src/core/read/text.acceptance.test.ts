import { expect, it } from "vitest";
import { clean } from "../rules";
import { defaultRules } from "../model";
import { readFile } from "./index";

function csv(input: string) {
  return readFile("data.csv", new TextEncoder().encode(input).buffer);
}

it("A-CSV-8 keeps interior and trailing empty records regular until blank removal", async () => {
  const grid = (await csv("A;B\r\n\r\n1;2\r\n\r\n")).grid();
  expect(grid.rows.map((row) => row.sourceRow)).toStrictEqual([1, 2, 3, 4]);
  expect(grid.rows[1]?.cells).toStrictEqual([null, null]);
  const settings = {
    rules: { ...defaultRules, convertNumbers: true },
    headerRow: 1,
    choices: {},
    dataLocale: "fr-FR" as const,
  };
  const result = clean(grid, settings);
  expect(result.flags).toStrictEqual([]);
  expect(result.counters.emptyRowsRemoved).toBe(2);
  expect(result.counters.numbersConverted).toBe(2);
  const quoted = (await csv('A;B\n""\n')).grid();
  expect(clean(quoted, settings).flags[0]?.flag).toBe("irregularRow");
});

it.each(["utf-16le", "utf-16be"] as const)("R8 detects mixed parity in %s", async (encoding) => {
  const bytes = Buffer.from("Nom;Ville\nĀ;Paris", "utf16le");
  if (encoding === "utf-16be") bytes.swap16();
  const data = Uint8Array.from(bytes).buffer;
  await expect(readFile("data.txt", data)).rejects.toMatchObject({
    code: "encoding",
    details: [encoding],
  });
  const result = await readFile("data.txt", data, { encoding });
  expect(result.grid().rows[1]?.cells[0]?.v).toBe("Ā");
});

it("R9 retries a failed semicolon guess with a comma", async () => {
  const source = '"Ville",Note;interne\n"Paris",Bon;vu';
  const grid = (await csv(source)).grid();
  expect(grid.separator).toBe(",");
  expect(grid.rows[1]?.cells.map((cell) => cell?.v)).toEqual(["Paris", "Bon;vu"]);
  const bytes = new TextEncoder().encode(source);
  await expect(readFile("data.csv", bytes.buffer, { separator: ";" })).rejects.toThrow("corrupt");
  await expect(csv('"Broken"x;1,2')).rejects.toMatchObject({ details: ["1", '"Broken"x;1,2'] });
});

it("R13 pinpoints a NUL in a physical line after CRLF", async () => {
  await expect(csv("A\0B")).rejects.toMatchObject({ details: ["1", "2", "nul"] });
  await expect(csv("Nom;Ville\r\nAnne;Lyo\0n")).rejects.toMatchObject({
    code: "corrupt",
    details: ["2", "9", "nul"],
  });
});

it("R14 distinguishes physical encoding line 4 from CSV record 3", async () => {
  const bytes = Buffer.from('A;B\n"premiere ligne\nsuite";ok\né;fin', "latin1");
  const grid = (await readFile("data.csv", Uint8Array.from(bytes).buffer)).grid();
  expect(grid.invalidLine).toBe(4);
  expect(grid.rows[2]?.sourceRow).toBe(3);
  expect(grid.rows[2]?.cells[0]?.v).toBe("é");
});

it("CE3 prefers a tab over a comma when both split every record the same way", async () => {
  const grid = (await csv("1,00\t2,00\t3,00\n4,00\t5,00\t6,00\n")).grid();
  expect(grid.separator).toBe("\t");
  expect(grid.rows[1]?.cells.map((cell) => cell?.v)).toEqual(["4,00", "5,00", "6,00"]);
  const french = (await csv("1,5;2,5\n3,5;4,5\n")).grid();
  expect(french.separator).toBe(";");
});

it("REV5 keeps the pipe of a headerless file with decimal commas", async () => {
  const grid = (await csv("1,00|2,00|3,00\n4,00|5,00|6,00\n")).grid();
  expect(grid.separator).toBe("|");
  expect(grid.rows[0]?.cells.map((cell) => cell?.v)).toEqual(["1,00", "2,00", "3,00"]);
});

it("REV4 retries in preference order, so a tab file keeps its decimal commas", async () => {
  const input = 'A1\t"Format;""XL"""\tBleu;Uni\t12,50\nA2\t"Format;""XS"""\tGris;Uni\t13,50\n';
  const grid = (await csv(input)).grid();
  expect(grid.separator).toBe("\t");
  expect(grid.rows[0]?.cells.map((cell) => cell?.v)).toEqual([
    "A1",
    'Format;"XL"',
    "Bleu;Uni",
    "12,50",
  ]);
});

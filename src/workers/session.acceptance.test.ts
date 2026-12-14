import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { processRequest } from "./session";
import type { ExportOptions, Format } from "./protocol";

const options: ExportOptions = {
  language: "fr",
  protect: true,
  log: true,
  separator: ";",
  confirmed: false,
};
function open(file: File) {
  return processRequest({ type: "open", file, options: {}, language: "fr" });
}
function download(format: Format, overrides: Partial<ExportOptions> = {}) {
  return processRequest({ type: "export", options: { ...options, ...overrides }, format });
}

it("A-FX-1 A-OUT-1 requires a sheet and derives filenames from the source", async () => {
  const name = "formules.xlsx";
  const bytes = Uint8Array.from(readFileSync("acceptance/fixtures/" + name));
  expect(await open(new File([bytes], name))).toEqual({
    type: "sheets",
    sheets: ["Formules", "Annexe"],
  });
  expect(await download("xlsx")).toMatchObject({ type: "error" });
  const reply = await processRequest({ type: "select", sheet: "Formules", language: "fr" });
  expect(reply.type).toBe("preview");
  expect(await download("xlsx")).toMatchObject({ type: "download", name: "formules-nettoye.xlsx" });
  expect(await download("xlsx", { language: "en" })).toMatchObject({
    name: "formules-cleaned.xlsx",
  });
});

it("A-FX-6 blocks all downloads until missing values are acknowledged", async () => {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Input", "Output"],
    [2, 4],
  ]);
  // SheetJS writes a numeric cell without a value as #NUM!, so use an untyped formula.
  sheet["B2"] = { t: "z", f: "A2*2" };
  XLSX.utils.book_append_sheet(book, sheet, "Data");
  const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const response = await open(new File([buffer], "calcul.xlsx"));
  expect(response).toMatchObject({ type: "preview", preview: { missingFormulas: ["B2"] } });
  for (const format of ["xlsx", "csv", "m"] as const) {
    expect(await download(format)).toEqual({ type: "error", code: "formulas", details: [] });
    expect(await download(format, { confirmed: true })).toMatchObject({ type: "download" });
  }
});

it("A-ERR-2 A-CSV-6 clears stale data on failure, recovers and pages by source row", async () => {
  expect(await open(new File([""], "empty.csv"))).toEqual({
    type: "error",
    code: "empty",
    details: [],
  });
  expect(await download("csv")).toMatchObject({ type: "error" });
  const rows = Array.from({ length: 26 }, (_, i) => String(i) + "; alpha ");
  const response = await open(new File([["Ref;Name", ...rows].join("\n")], "a.b.csv"));
  if (response.type !== "preview") throw Error(response.type);
  expect(response.preview.page.after).toHaveLength(25);
  const next = await processRequest({ type: "page", index: 1 });
  if (next.type !== "page") throw Error(next.type);
  expect(next.page.before[0]?.cells[1]?.v).toBe(" alpha ");
  expect(next.page.after[0]?.cells[1]?.v).toBe("alpha");
  const { settings } = response.preview;
  const rules = { ...settings.rules, trimEdges: false };
  const again = await processRequest({ type: "clean", settings: { ...settings, rules } });
  if (again.type !== "preview") throw Error(again.type);
  expect(again.preview.page.after[0]?.cells[1]?.v).toBe(" alpha ");
  expect(await download("csv")).toMatchObject({ name: "a.b-nettoye.csv" });
});

it("R12 prefixes the address of a long cell with the source sheet name", async () => {
  const book = XLSX.utils.book_new();
  const long = "a".repeat(32761) + "_x0041";
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Nom"], [long]]), "Mes clients");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  expect((await open(new File([bytes], "clients.xlsx"))).type).toBe("preview");
  expect(await download("xlsx")).toMatchObject({
    type: "error",
    code: "escapedCells",
    details: ["'Mes clients'!A2"],
  });
});

it("A-M-3 refuses only M without a header and keeps CSV and XLSX available", async () => {
  const initial = await open(new File(["Alice;1\nBob;2"], "names.csv"));
  if (initial.type !== "preview") throw Error(initial.type);
  const settings = { ...initial.preview.settings, headerRow: null };
  expect(await processRequest({ type: "clean", settings })).toMatchObject({ type: "preview" });
  for (const language of ["fr", "en"] as const) {
    expect(await download("m", { language })).toMatchObject({ type: "error", code: "noHeader" });
    expect(await download("csv", { language })).toMatchObject({ type: "download" });
    expect(await download("xlsx", { language })).toMatchObject({ type: "download" });
  }
});

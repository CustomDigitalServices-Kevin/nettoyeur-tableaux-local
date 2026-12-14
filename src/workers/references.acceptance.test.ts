import { expect, it } from "vitest";
import * as XLSX from "xlsx";
import { processRequest } from "./session";

it("R10 sends only 100 of 10,000 error values and uncached formula references", async () => {
  const sheet = XLSX.utils.aoa_to_sheet([["Résultat", "Formule"]]);
  for (let row = 2; row <= 10001; row++) {
    sheet["A" + String(row)] = { t: "e", v: 42 };
    sheet["B" + String(row)] = { t: "z", f: "A" + String(row) };
  }
  sheet["!ref"] = "A1:B10001";
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Data");
  const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const file = new File([buffer], "many.xlsx");
  const response = await processRequest({ type: "open", file, options: {}, language: "fr" });
  if (response.type !== "preview") throw Error(response.type);
  const { preview } = response;
  const errors = preview.flags.find((item) => item.flag === "errorValues");
  expect(errors?.cells).toHaveLength(100);
  expect(errors).toMatchObject({ count: 10000, omittedReferences: 9900 });
  expect(preview.missingFormulas).toHaveLength(100);
  expect(preview).toMatchObject({ omittedFormulas: 9900 });
});

it("R10 caps failed conversion references without changing the source record numbers", async () => {
  const file = new File(["Amount\n" + "bad\n".repeat(150)], "data.csv");
  const initial = await processRequest({ type: "open", file, options: {}, language: "en" });
  if (initial.type !== "preview") throw Error(initial.type);
  const response = await processRequest({
    type: "clean",
    settings: { ...initial.preview.settings, choices: { locks: { Amount: "number" } } },
  });
  if (response.type !== "preview") throw Error(response.type);
  const blocked = response.preview.flags.find((item) => item.flag === "conversionBlocked");
  expect(blocked?.failing).toHaveLength(100);
  expect(blocked?.failing?.at(-1)?.sourceRow).toBe(101);
  expect(blocked).toMatchObject({ omittedReferences: 50 });
});

it("R10 keeps the last invalid date out of the preview summary", async () => {
  const values = "31/02/2025\n".repeat(100) + "31/02/2026";
  const file = new File(["Date\n" + values], "dates.csv");
  const source = await processRequest({ type: "open", file, options: {}, language: "en" });
  if (source.type !== "preview") throw Error(source.type);
  const { settings } = source.preview;
  const rules = { ...settings.rules, convertDates: true };
  const response = await processRequest({ type: "clean", settings: { ...settings, rules } });
  if (response.type !== "preview") throw Error(response.type);
  expect(response.preview.profile.Date?.reason).not.toContain("31/02/2026");
  expect(response.preview.flags[0]?.omittedReferences).toBe(1);
});

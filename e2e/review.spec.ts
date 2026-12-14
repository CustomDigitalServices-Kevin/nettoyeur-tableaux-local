import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { messages } from "../src/i18n/messages";
import { download, fits, load, openApp, ready } from "./helpers";

async function upload(page: Page, buffer: Buffer) {
  await page.getByTestId("file").setInputFiles({ name: "test.csv", mimeType: "text/csv", buffer });
  await ready(page);
}

test("R9 retries other separators and keeps the selector after errors", async ({ page }) => {
  await openApp(page);
  await upload(page, Buffer.from('"Ville",Note;interne\n"Paris",Bon;vu'));
  const selector = page.getByTestId("separator");
  await expect(selector).toHaveValue(",");
  await expect(page.getByTestId("preview")).toContainText("Bon;vu");
  await selector.selectOption(";");
  await ready(page);
  await expect(page.getByTestId("error")).toContainText(messages.fr.error_corrupt);
  await expect(selector).toBeEnabled();
  await selector.selectOption(",");
  await ready(page);
  await expect(page.getByTestId("error")).toHaveCount(0);
  await expect(page.getByTestId("preview")).toContainText("Paris");
  await upload(page, Buffer.from('"Broken"x;1,2'));
  await expect(page.getByTestId("error")).toContainText(messages.fr.error_corrupt);
  await expect(selector).toBeEnabled();
});

test("R13 locates a null character in its physical file line", async ({ page }) => {
  await openApp(page);
  await upload(page, Buffer.from("Nom;Ville\r\nAnne;Lyo\0n"));
  const error = page.getByTestId("error");
  await expect(error).toContainText(messages.fr.fileLine + " 2");
  await expect(error).toContainText(messages.fr.nullPosition.replace("{n}", "9"));
});

test("R14 distinguishes physical line 4 from CSV record 3", async ({ page }) => {
  await openApp(page);
  await upload(page, Buffer.from('A;B\n"premiere ligne\nsuite";ok\né;fin', "latin1"));
  await expect(page.getByText(messages.fr.fileLine + " 4")).toBeVisible();
  const preview = page.getByTestId("preview");
  await expect(preview).toContainText(messages.fr.record);
  const record = preview.locator("tbody tr").filter({ hasText: "é" });
  await expect(record.getByRole("rowheader")).toHaveText("3");
});

test("A-HDR-9 warns before exporting a limited source range", async ({ page }) => {
  await openApp(page);
  await load(page, "decale-dimension-courte.xlsx");
  const flags = page.getByTestId("flags");
  await expect(flags).toContainText(messages.fr.outsideDimension);
  await expect(flags).toContainText("B3:B4");
  await expect(flags).toContainText("B3:C5");
  await expect(flags).toContainText(messages.fr.saveAgain);
  await expect(page.getByTestId("preview").locator("tbody tr")).toHaveCount(1);
  await fits(page);
  await load(page, "decale-dimension-a1.xlsx");
  await expect(page.getByText(messages.fr.outsideDimension)).toHaveCount(0);
  await expect(page.getByTestId("preview").locator("tbody tr")).toHaveCount(2);
});

for (const language of ["fr", "en"] as const) {
  test("A-M-3 explains why M requires a header in " + language, async ({ page }) => {
    await openApp(page, language);
    await load(page, "sans-entete.xlsx");
    await page.getByTestId("no-header").check();
    await ready(page);
    await expect(page.getByTestId("export-m")).toBeDisabled();
    await expect(page.getByText(messages[language].error_noHeader)).toBeVisible();
    await expect(page.getByTestId("export-xlsx")).toBeEnabled();
    await expect(page.getByTestId("export-csv")).toBeEnabled();
    await fits(page);
  });
}

// The lead checks the downloaded CSV files in Excel with check-csv-injection.ps1.
test("A-INJ-2 A-INJ-7 lists protected cells and matches three CSV oracles", async ({ page }) => {
  await openApp(page);
  await load(page, "injection.xlsx");
  await page.getByTestId("sheet").selectOption("Injection");
  await ready(page);
  await page.getByTestId("data-locale").selectOption("fr-FR");
  await ready(page);
  const details = page.getByTestId("protected-cells");
  await details.locator("summary").click();
  const rows = [2, 4, 5, 7, 8, 9, 11, 12, 13, 14, 15, 17];
  await expect(details.getByRole("listitem")).toHaveText(
    rows.map((row) => "Texte · " + messages.fr.sourceRow + " " + String(row)),
  );
  await fits(page);
  for (const [file, trim, delimiter] of [
    ["injection-trim.csv", true, ";"],
    ["injection-sans-trim.csv", false, ";"],
    ["injection-trim-virgule.csv", true, ","],
  ] as const) {
    await page.getByTestId("rule-trimEdges").setChecked(trim);
    await ready(page);
    await page.getByTestId("csv-separator").selectOption(delimiter);
    await expect(page.getByText("12 " + messages.fr.prefix)).toBeVisible();
    const { bytes } = await download(page, "csv");
    expect(bytes).toEqual(await readFile("acceptance/expected/csv/" + file));
  }
});

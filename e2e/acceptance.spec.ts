import { limits } from "../src/core/limits";
import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { utils, write } from "xlsx";
import { download, fits, load, openApp, ready } from "./helpers";
import { messages, LOCALE_STORAGE_KEY } from "../src/i18n/messages";

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const severe = violations.filter(
    (item) => item.impact === "critical" || item.impact === "serious",
  );
  const targets = severe.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target) }));
  expect(targets).toEqual([]);
  await fits(page);
}

test("A-FX-6 confirms missing formula results before allowing downloads", async ({ page }) => {
  await openApp(page);
  const sheet = utils.aoa_to_sheet([
    ["Input", "Result"],
    [10, 20],
  ]);
  sheet.B2 = { t: "z", f: "A2*2" };
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, "Data");
  await page.getByTestId("file").setInputFiles({
    name: "formula.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer),
  });
  await ready(page);
  await expect(page.getByText(messages.fr.missing)).toBeVisible();
  await expect(page.getByText("B2", { exact: false })).toBeVisible();
  for (const id of ["xlsx", "csv", "m"]) {
    await expect(page.getByTestId("export-" + id)).toBeDisabled();
  }
  await page.getByTestId("formula-confirm").check();
  await expect(page.getByTestId("export-xlsx")).toBeEnabled();
  await download(page, "xlsx");
});

test("A-DAT-3 A-DAT-5 A-ID-7 shows the discrepancies next to M", async ({ page }) => {
  await openApp(page);
  await load(page, "dates-1900.xlsx");
  const panel = page.getByTestId("export-m").locator("..");
  await expect(panel).toContainText(messages.fr.fictitiousDate);
  await expect(panel).toContainText(messages.fr.timeOfDay);
  await expect(page.getByTestId("preview")).toContainText("03/04/2025");
  await load(page, "identifiants.xlsx");
  await expect(panel).toContainText(messages.fr.codeWidths);
});

test("A-LOG-2 reports the affected address and keeps CSV available", async ({ page }) => {
  await openApp(page, "en");
  const text = "a".repeat(limits.characters + 1);
  await page.getByTestId("file").setInputFiles({
    name: "long.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name\n" + text),
  });
  await ready(page);
  await page.getByTestId("export-xlsx").click();
  await expect(page.getByTestId("error")).toContainText(/\bA2\b/);
  await expect(page.getByTestId("error")).not.toContainText("Data!");
  expect((await download(page, "csv")).bytes.toString()).toContain(text);
});

async function tabTo(page: Page, id: string) {
  for (let n = 0; n < 70; n++) {
    await page.keyboard.press("Tab");
    const active = await page.getByTestId(id).evaluate((el) => el === document.activeElement);
    if (active) return;
  }
  throw Error("Unreachable keyboard control " + id);
}

for (const language of ["fr", "en"] as const) {
  const labels = messages[language];
  test("A-I18N-1 A-OUT-1 A-OUT-2 accessible keyboard workflow " + language, async ({ page }) => {
    await openApp(page, language);
    await accessible(page);
    await tabTo(page, "example");
    await page.keyboard.press("Enter");
    await ready(page);
    await expect(page.getByTestId("preview")).toContainText("01000");
    await tabTo(page, "rule-removeDuplicates");
    await page.keyboard.press("Space");
    await ready(page);
    await expect(page.getByTestId("rule-removeDuplicates")).toBeChecked();
    await expect(page.getByTestId("preview")).toContainText("3 " + labels.rows);
    await expect(page.getByText(labels.powerApps)).toContainText("Ctrl+T");
    await accessible(page);
    await tabTo(page, "export-xlsx");
    const { name } = await download(page, "xlsx");
    expect(name).toBe(language === "fr" ? "contacts-nettoye.xlsx" : "contacts-cleaned.xlsx");
    const culture = language === "fr" ? "fr-FR" : "en-US";
    await expect(page.getByTestId("data-locale")).toHaveValue(culture);
    const other = language === "fr" ? "en" : "fr";
    await page.getByTestId("lang-" + other).press("Enter");
    await ready(page);
    await expect(page.locator("html")).toHaveAttribute("lang", other);
    await expect(page.getByTestId("data-locale")).toHaveValue(culture);
    const stored = await page.evaluate(() =>
      Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]),
    );
    expect(stored).toEqual([[LOCALE_STORAGE_KEY, other]]);
    await page.getByTestId("licenses").press("Enter");
    await expect(page.getByRole("dialog")).toContainText("Apache License");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("A-FX-1 A-FX-5 A-INJ-2 A-INJ-3 A-INJ-6 export warnings " + language, async ({ page }) => {
    await openApp(page, language);
    await load(page, "injection.xlsx");
    await expect(page.getByTestId("export-csv")).toHaveCount(0);
    await page.getByTestId("sheet").selectOption("Injection");
    await ready(page);
    await expect(page.getByText(labels.warning)).toBeVisible();
    await expect(page.getByText(labels.csvWarning)).toContainText("OWASP");
    await expect(page.getByTestId("protect")).toBeChecked();
    await expect(page.getByText("12 " + labels.prefix)).toBeVisible();
    await page.getByTestId("rule-trimEdges").uncheck();
    await ready(page);
    await expect(page.getByText("12 " + labels.prefix)).toBeVisible();
    await page.getByTestId("protect").uncheck();
    await expect(page.getByText(labels.unprotected)).toBeVisible();
    const csv = (await download(page, "csv")).bytes.toString();
    expect(csv).toContain("=1+1");
    expect(csv).not.toContain("'=1+1");
  });
}

test("A-CRM-2 A-CRM-3 A-CRM-4 offers explicit choices for ambiguous dates and encoding", async ({
  page,
}) => {
  await openApp(page);
  await load(page, "export-crm-fictif-ansi.csv");
  await expect(page.getByTestId("encoding")).toHaveValue("windows-1252");
  await expect(page.getByTestId("header")).toHaveValue("3");
  const flags = page.getByTestId("flags");
  await expect(flags).toContainText(messages.fr.ansiQuestionMarks);
  await expect(flags).toContainText(messages.fr.dateOrderChoiceRequired);
  for (const name of ["Date de création", "Date relance"]) {
    const order = page.getByTestId("order-" + name);
    await expect(order).toHaveValue("");
    await order.selectOption("DMY");
    await ready(page);
    await expect(order).toHaveValue("DMY");
  }
  await expect(flags).not.toContainText(messages.fr.dateOrderChoiceRequired);
  const count = page.getByTestId("preview").getByText(messages.fr.datesConverted).locator("..");
  await expect(count).toContainText("14");
});

test("A-CSV-4 surfaces shifted fields and suspends conversion until confirmed", async ({
  page,
}) => {
  await openApp(page, "en");
  await load(page, "csv-virgule-en-decale.csv");
  const flags = page.getByTestId("flags");
  await expect(flags).toContainText("234.56");
  await expect(flags).toContainText(messages.en.suspended);
  await page.getByTestId("rule-convertNumbers").check();
  await ready(page);
  const count = page.getByTestId("preview").getByText(messages.en.numbersConverted).locator("..");
  await expect(count).toContainText("0");
  await page.getByTestId("irregular-confirm").check();
  await ready(page);
  await expect(count).toContainText("3");
  await fits(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await fits(page);
});

for (const language of ["fr", "en"] as const) {
  const labels = messages[language];
  test(
    "A-ERR-0 A-ERR-1 A-ERR-2 A-ERR-3 A-CSV-6 recovers from rejected files " + language,
    async ({ page }) => {
      await openApp(page, language);
      for (const ext of ["xls", "xlsm", "xlsb", "ods", "pdf"]) {
        await page.getByTestId("file").setInputFiles({
          name: "input." + ext,
          mimeType: "application/octet-stream",
          buffer: Buffer.from("data"),
        });
        await expect(page.getByTestId("error")).toContainText(labels.error_unsupported);
      }
      for (const [fixture, expected] of [
        ["chiffre.xlsx", labels.error_encrypted],
        ["csv-vide.csv", labels.error_empty],
        ["xlsx-tronque.xlsx", labels.error_corrupt],
        ["pas-un-classeur.xlsx", labels.error_corrupt],
        ["csv-binaire-corrompu.csv", labels.error_corrupt],
      ] as const) {
        await load(page, fixture);
        await expect(page.getByTestId("error")).toContainText(expected);
        await expect(page.getByTestId("example")).toBeEnabled();
      }
      await load(page, "decale.xlsx");
      await expect(page.getByTestId("error")).toHaveCount(0);
      await expect(page.getByTestId("preview")).toContainText("Nom");
    },
  );
}

test("A-ERR-4 shows the actual limit, interrupts work and creates a fresh worker", async ({
  page,
}) => {
  await openApp(page);
  await page.getByTestId("file").setInputFiles({
    name: "oversized.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("a" + ";".repeat(999) + "\n".repeat(Math.ceil(limits.cells / 1000) + 2)),
  });
  await expect(page.getByTestId("error")).toContainText(String(limits.cells));
  const previous = page.workers()[0];
  if (!previous) throw Error("No running worker");
  const closed = previous.waitForEvent("close");
  const created = page.waitForEvent("worker");
  // Act on the first frame with the cancel button so fast machines can also exercise cancellation.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="cancel"]');
      if (button) {
        observer.disconnect();
        button.click();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.getByTestId("file").setInputFiles({
    name: "many.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name;City;Value\n" + " Alice ;Lyon;10\n".repeat(100_000)),
  });
  await closed;
  expect(await created).not.toBe(previous);
  await ready(page);
  await expect(page.getByTestId("preview")).toHaveCount(0);
  await page.getByTestId("example").click();
  await expect(page.getByTestId("preview")).toContainText("Dupont");
});

test("ES10 ES11 displays CSV diagnostics and offers a BOM-less Unicode retry", async ({ page }) => {
  await openApp(page);
  const file = page.getByTestId("file");
  const error = page.getByTestId("error");
  await file.setInputFiles({
    name: "broken.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Nom;Ville\nAlice;"Lyon"extra'),
  });
  await expect(error).toContainText(messages.fr.fileLine + " 2");
  await expect(error).toContainText('Alice;"Lyon"extra');
  await file.setInputFiles({
    name: "contacts.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Nom\tVille\nAlice\tLyon", "utf16le"),
  });
  await expect(error).toContainText("UTF-16LE");
  await page.getByTestId("encoding").selectOption("utf-16le");
  await ready(page);
  await expect(page.getByTestId("preview")).toContainText("Lyon");
  await expect(error).toHaveCount(0);
});

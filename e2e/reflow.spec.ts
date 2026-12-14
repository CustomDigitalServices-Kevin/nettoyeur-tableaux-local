import { expect, test, type Page } from "@playwright/test";
import { messages } from "../src/i18n/messages";
import { download, fits, openApp, ready } from "./helpers";

const labels = messages.fr;

async function contacts(page: Page) {
  const rows = Array.from({ length: 30 }, (_, i) => " Client " + String(i) + " ;Lyon;10;01000");
  const source = ["Nom;Ville;Montant;Code postal", ...rows, rows[0]].join("\r\n");
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("browse").click();
  await (
    await chooser
  ).setFiles({
    name: "contacts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(source),
  });
  await ready(page);
  await expect(page.getByTestId("preview")).toContainText("31 lignes");
  await fits(page);
}

async function compare(page: Page) {
  const preview = page.getByTestId("preview");
  const button = (name: string) => preview.getByRole("button", { name, exact: true });
  const first = preview.locator("tbody tr").first().locator("td").first();
  await button(labels.before).click();
  expect(await first.evaluate((cell) => cell.lastChild?.textContent)).toBe(" Client 0 ");
  await button(labels.after).click();
  expect(await first.evaluate((cell) => cell.lastChild?.textContent)).toBe("Client 0");
  await button(labels.next).click();
  await ready(page);
  await expect(preview).toContainText("Client 29");
  await expect(button(labels.next)).toBeDisabled();
  await button(labels.prev).click();
  await ready(page);
  await expect(button(labels.prev)).toBeDisabled();
  const postalCode = preview.locator("tbody tr").first().locator("td").last();
  await postalCode.scrollIntoViewIfNeeded();
  await expect(postalCode).toBeInViewport();
  await expect(postalCode).toHaveText("01000");
  await fits(page);
}

test("WCAG 1.4.10 preserves the complete workflow at 320 CSS pixels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openApp(page);
  await fits(page);
  await contacts(page);
  await expect(page.getByTestId("header")).toHaveValue("1");
  await expect(page.getByTestId("separator")).toHaveValue(";");
  await page.getByTestId("data-locale").selectOption("en-US");
  await ready(page);
  await expect(page.getByTestId("data-locale")).toHaveValue("en-US");
  await fits(page);
  await page.getByTestId("lock-Montant").selectOption("number");
  await ready(page);
  await expect(page.getByTestId("lock-Montant")).toHaveValue("number");
  await page.getByTestId("rule-removeDuplicates").check();
  await ready(page);
  await expect(page.getByTestId("preview")).toContainText("30 lignes");
  await compare(page);
  for (const format of ["xlsx", "csv", "m"] as const) {
    const button = page.getByTestId("export-" + format);
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 0.95 });
    const file = await download(page, format);
    expect(file.name).toBe("contacts-nettoye." + format);
    if (format === "csv") expect(file.bytes.toString()).toContain("Client 29,Lyon,10,01000");
    await fits(page);
  }
});

test("WCAG 1.4.4 keeps preview data and controls usable at 200% text size", async ({ page }) => {
  await openApp(page);
  await contacts(page);
  const preview = page.getByTestId("preview");
  const content = preview.locator("dt, dd, td, button");
  const scales = () =>
    content.evaluateAll((items) =>
      items.map((item) => Number.parseFloat(getComputedStyle(item).fontSize)),
    );
  const initial = await scales();
  expect(initial.length).toBeGreaterThan(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const enlarged = await scales();
  expect(enlarged).toHaveLength(initial.length);
  enlarged.forEach((value, i) => {
    expect(value).toBeCloseTo(2 * Number(initial[i]), 1);
  });
  const clipped = await content.evaluateAll((items) =>
    items
      .filter((item) => item.scrollHeight > item.clientHeight + 1)
      .map((item) => item.textContent),
  );
  expect(clipped).toEqual([]);
  await compare(page);
  await download(page, "xlsx");
});

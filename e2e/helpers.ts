import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function ready(page: Page) {
  await expect(page.getByTestId("ready")).toBeVisible();
}

export async function openApp(page: Page, language: "fr" | "en" = "fr") {
  await page.goto("./?lang=" + language);
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
}

export async function load(page: Page, fixture: string) {
  await page.getByTestId("file").setInputFiles("acceptance/fixtures/" + fixture);
  await ready(page);
}

export async function download(page: Page, format: "csv" | "xlsx" | "m") {
  const event = page.waitForEvent("download");
  await page.getByTestId("export-" + format).press("Enter");
  const file = await event;
  const bytes = await readFile(await file.path());
  expect(bytes.length).toBeGreaterThan(0);
  await ready(page);
  return { name: file.suggestedFilename(), bytes };
}

export async function fits(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

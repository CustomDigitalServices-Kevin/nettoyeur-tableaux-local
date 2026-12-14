import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { download, load, openApp, ready } from "./helpers";

test("A-NET-1 permits only build GETs and blocks page and worker fetch", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw Error("Missing baseURL");
  const allowed = new Set([baseURL]);
  const root = resolve("dist");
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = relative(root, resolve(file.parentPath, file.name)).replaceAll("\\", "/");
    allowed.add(new URL(path, baseURL).href);
  }
  const rejected: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["blob:", "data:", "about:"].includes(url.protocol)) return;
    if (url.href === baseURL + "?lang=fr") url.search = "";
    if (!allowed.has(url.href) || request.method() !== "GET") rejected.push(request.url());
  });
  page.on("websocket", (socket) => rejected.push(socket.url()));
  await openApp(page);
  const worker = page.workers()[0];
  if (!worker) throw Error("Missing worker");
  expect(worker.url()).toMatch(/^blob:/);
  const target = new URL("index.html?blocked", baseURL).href;
  const refusal = (url: string) =>
    fetch(url).then(
      () => false,
      () => true,
    );
  expect(await page.evaluate(refusal, target)).toBe(true);
  expect(await worker.evaluate(refusal, target)).toBe(true);
  await load(page, "export-crm-fictif.xlsx");
  await expect(page.getByTestId("preview")).toContainText("Dupont");
  await download(page, "xlsx");
  await load(page, "csv-utf16le-bom.txt");
  await expect(page.getByTestId("encoding")).toHaveValue("utf-16le");
  await download(page, "csv");
  await load(page, "csv-virgule-en.csv");
  await expect(page.getByTestId("separator")).toHaveValue(",");
  await download(page, "m");
  expect(rejected).toEqual([]);
});

test("A-NET-2 cleans and downloads all formats offline as soon as ready", async ({
  page,
  context,
}) => {
  await openApp(page);
  await context.setOffline(true);
  await load(page, "export-crm-fictif.xlsx");
  await expect(page.getByTestId("preview")).toContainText("06000");
  await page.getByTestId("rule-removeDuplicates").check();
  await ready(page);
  await expect(page.getByTestId("preview")).toContainText("6 lignes");
  const workbook = await download(page, "xlsx");
  expect(workbook.bytes.subarray(0, 2).toString()).toBe("PK");
  const csv = await download(page, "csv");
  expect(csv.bytes.toString()).toContain("Dupont;01000");
  const m = await download(page, "m");
  expect(m.bytes.toString()).toContain("RemoveDuplicates = true");
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((name) => name !== "cds.nettoyeur-tableaux.v1.locale")).toEqual([]);
});

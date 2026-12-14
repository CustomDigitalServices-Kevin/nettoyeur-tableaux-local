import { chromium } from "@playwright/test";
import { performance } from "node:perf_hooks";
import { stat } from "node:fs/promises";
import { utils, write } from "xlsx";

const url = "http://127.0.0.1:4173/outils/nettoyeur-tableaux/app/";

function sample(count) {
  const columns = ["Client", "Ville", "Date", "Montant", "Code", "Validé", "Quantité", "Produit"];
  const rows = Array.from({ length: count }, (_, index) => [
    " C" + String(index) + " ",
    index % 2 ? "Lyon" : "Paris",
    "25/12/2025",
    "1 234,56",
    "01000",
    index % 2 === 0,
    index % 100,
    "Produit " + String(index % 1000),
  ]);
  const sheet = utils.aoa_to_sheet([columns, ...rows], { dense: true });
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, "Contacts");
  return write(book, { type: "buffer", bookType: "xlsx", compression: true });
}

// SheetJS writes these synthetic files without ZIP comments.
function sizes(buffer) {
  const end = buffer.length - 22;
  let index = buffer.readUInt32LE(end + 16);
  let expanded = 0;
  let maxRatio = 0;
  while (index < end) {
    if (buffer.readUInt32LE(index) !== 0x02014b50) throw Error("Invalid ZIP directory");
    const size = buffer.readUInt32LE(index + 24);
    const compressed = buffer.readUInt32LE(index + 20);
    expanded += size;
    maxRatio = Math.max(maxRatio, size / Math.max(1, compressed));
    index +=
      46 +
      buffer.readUInt16LE(index + 28) +
      buffer.readUInt16LE(index + 30) +
      buffer.readUInt16LE(index + 32);
  }
  return { bytes: buffer.length, expanded, maxRatio: maxRatio.toFixed(2) };
}

async function measure(page, count) {
  const buffer = sample(count);
  await page.goto(url + "?lang=fr");
  await page.getByTestId("ready").waitFor();
  const start = performance.now();
  await page.getByTestId("file").setInputFiles({
    name: "sample.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
  const error = page.getByTestId("error");
  await page.getByTestId("preview").or(error).waitFor();
  const preview = performance.now();
  const report = {
    count,
    cells: (count + 1) * 8,
    ...sizes(buffer),
    previewMs: Math.round(preview - start),
  };
  if (await error.isVisible()) return { ...report, refusal: await error.innerText() };
  const event = page.waitForEvent("download");
  await page.getByTestId("export-xlsx").click();
  const file = await event;
  const output = await stat(await file.path());
  return { ...report, exportMs: Math.round(performance.now() - preview), outputBytes: output.size };
}

const browser = await chromium.launch();
try {
  for (const count of [10_000, 50_000, 100_000]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(180_000);
    console.log(JSON.stringify(await measure(page, count)));
    await page.close();
  }
} finally {
  await browser.close();
}

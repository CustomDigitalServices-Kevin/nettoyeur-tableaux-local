import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { clean } from "../src/core/rules";
import { generateM } from "../src/core/export/m";
import { cases } from "../src/test/oracles";

it.each(cases)("write $id for the Power Query bench", (entry) => {
  const { decisions } = clean(entry.grid(), entry.settings);
  const bytes = Buffer.from(generateM(entry.fixture, decisions, entry.language));
  const filename = entry.id + ".m";
  mkdirSync("acceptance-out/m", { recursive: true });
  writeFileSync("acceptance-out/m/" + filename, bytes);
  expect(bytes).toEqual(readFileSync("acceptance/reference-m/" + filename));
});

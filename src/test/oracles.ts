import { readFileSync, readdirSync } from "node:fs";
import type { Book, Decisions, Grid, Language, Result, Settings, Separator } from "../core/model";
import { readFile } from "../core/read";

interface Reference {
  fixture: string;
  expected: string;
  language: Language;
  decisions: Decisions;
}

type Oracle = Omit<Result, "decisions" | "powerQueryOverrides"> &
  Settings & {
    fixture: string;
    sheet?: string | null;
    encoding?: string;
    separator?: Separator;
    mustMatchPowerQuery: boolean;
    powerQueryOverrides?: Result["powerQueryOverrides"];
  };

const books = new Map<string, Book>();

export function loadGrid(fixture: string, sheet?: string): Grid {
  const book = books.get(fixture);
  if (!book) throw Error(fixture);
  return book.grid(sheet);
}

const directory = "acceptance/reference-m/decisions/";
export const cases = readdirSync(directory)
  .filter((file) => file.endsWith(".json"))
  .map((file) => {
    const ref = JSON.parse(readFileSync(directory + file, "utf8")) as Reference;
    const path = "acceptance/expected/" + ref.expected;
    const expected = JSON.parse(readFileSync(path, "utf8")) as Oracle;
    const { headerRow, dataLocale, rules, choices } = expected;
    return {
      id: file.slice(0, -5),
      fixture: ref.fixture,
      language: ref.language,
      decisions: ref.decisions,
      settings: { headerRow, dataLocale, rules, choices },
      expected,
      grid: () => loadGrid(ref.fixture, expected.sheet ?? undefined),
    };
  });

const fixtures = new Set([
  ...cases.map(({ fixture }) => fixture),
  "sans-entete.xlsx",
  "csv-cas-limites-1252.csv",
  "csv-cas-limites-utf8.csv",
  "csv-cas-limites-utf8-bom.csv",
  "csv-utf16le-bom.txt",
]);

// Archive validation is asynchronous. Grid selection stays synchronous for the engine tests.
for (const fixture of fixtures) {
  const path = "fixtures/" + fixture;
  const data = Uint8Array.from(readFileSync("acceptance/" + path));
  books.set(fixture, await readFile(fixture, data.buffer));
}

import { expect, it } from "vitest";
import { clean } from "../core/rules";
import { generateM } from "../core/export/m";
import variants from "../../acceptance/variants/variants.json";
import next from "../../acceptance/variants/expected/crm-mois-suivant.json";
import { readFileSync } from "node:fs";
import { numberValue } from "../core/profile/numbers";
import { parseDate } from "../core/profile/dates";
import { readFile } from "../core/read";
import { cases } from "./oracles";

function reference(id: string) {
  const entry = cases.find((candidate) => candidate.id === id);
  if (!entry) throw Error(id);
  return entry;
}

function variantBook(fixture: string) {
  const data = Uint8Array.from(readFileSync("acceptance/variants/" + fixture));
  return readFile(fixture, data.buffer);
}

it("A-CRM-6 reuses the same settings on a matching seven-row monthly export", async () => {
  const entry = reference(next.case);
  const grid = (await variantBook(next.fixture)).grid(entry.decisions.Sheet ?? undefined);
  const result = clean(grid, entry.settings);
  expect(result.output).toEqual(next.output);
  expect(result.decisions).toEqual(entry.decisions);
});

const checks = [
  ["colonnes-permutees", "Header = Decisions[OriginalHeader]", "HeaderChanged"],
  ["colonne-vide-remplie", "List.NonNullCount(Table.Column", "EmptyColumnFilled"],
  ["montant-texte", "FirstInvalid(Values", "NotANumber"],
  ["mal-groupe", "Text.Length(x) = 3", "NotANumber"],
  ["date-invalide", "ValidDate(v, k[Order], k[Separator])", "NotADate"],
  ["code-decimal", "Number.Round(v, 0) <> v", "NotAnInteger"],
  ["code-trop-grand", "v > 9007199254740991", "CodeTooLarge"],
  ["feuille-renommee", "Table.IsEmpty(Sheets)", "SheetNotFound"],
  ["champ-en-trop", "Columns = Width", "TooManyFields"],
] as const;

async function verifyDifference(variant: (typeof variants)[number], guard: string) {
  const { decisions, settings } = reference(variant.case);
  const book = await variantBook(variant.fixture);
  if (guard === "SheetNotFound") {
    expect(decisions.Sheet).toBeTruthy();
    expect(book.sheets).not.toContain(decisions.Sheet);
    return;
  }
  const grid = book.grid(decisions.Sheet ?? undefined);
  const rows = grid.rows.slice(decisions.RowsBeforeHeader + 1);
  if (guard === "TooManyFields") {
    const count = decisions.FieldCount ?? Infinity;
    expect(grid.width).toBeGreaterThan(count);
    expect(rows.find((row) => (row.fields ?? 0) > count)?.sourceRow).toBe(5);
    if (variant.name.startsWith("en-n03-")) {
      const surplus = rows.find((row) => row.sourceRow === 5)?.cells.slice(count);
      expect(surplus?.[0]?.v ?? "").toBe("");
      expect(surplus?.at(-1)?.v).toBeTruthy();
      if (variant.name.includes("-quote-")) {
        expect(rows.at(-1)?.cells.map((c) => c?.v)).toEqual([
          "13001",
          'ab"c',
          "5.00",
          "06/07/2025",
          "multi\nline",
          undefined,
          "x",
        ]);
      }
    }
    return;
  }
  if (guard === "HeaderChanged") {
    const header = clean(grid, settings).decisions.OriginalHeader;
    expect(header).not.toStrictEqual(decisions.OriginalHeader);
    expect(header).toEqual(expect.arrayContaining(decisions.OriginalHeader));
    return;
  }
  const column = variant.mustContain[0] ?? "";
  const index = decisions.ColumnNames.indexOf(column);
  expect(index).toBeGreaterThanOrEqual(0);
  const values = rows.map((row) => row.cells[index]?.v);
  if (guard === "EmptyColumnFilled") {
    expect(decisions.EmptyColumns).toContain(column);
    expect(values.some((v) => v !== undefined && v !== "")).toBe(true);
  } else if (guard === "NotANumber") {
    expect(decisions.Numbers.some((n) => n.Column === column)).toBe(true);
    const bad = variant.name.endsWith("mal-groupe") ? "1 2,5" : "abc";
    expect(values).toContain(bad);
    expect(numberValue(bad, decisions.Culture)).toBeNull();
  } else if (guard === "NotADate") {
    expect(decisions.Dates.some((d) => d.Column === column)).toBe(true);
    expect(values).toContain("31/02/2025");
    expect(parseDate("31/02/2025")?.DMY).toBeNull();
  } else {
    expect(decisions.Codes.some((c) => c.Column === column)).toBe(true);
    const numbers = values.filter((v) => typeof v === "number");
    if (guard === "NotAnInteger") expect(numbers.some((v) => !Number.isInteger(v))).toBe(true);
    else expect(numbers.some((v) => v > Number.MAX_SAFE_INTEGER)).toBe(true);
  }
}

// The lead runs every variant against the actual M runtime, including localized error details.
for (const variant of variants.filter((item) => item.mustContain.length > 0)) {
  const csv = variant.fixture.endsWith(".csv") ? "A-CSV-7 " : "";
  it("A-CRM-6 " + csv + "emits the refresh guard for " + variant.name, async () => {
    const guard = checks.find(([suffix]) => variant.name.endsWith(suffix));
    if (!guard) throw Error(variant.name);
    await verifyDifference(variant, guard[2]);
    const entry = reference(variant.case);
    const result = clean(entry.grid(), entry.settings);
    const m = generateM(entry.fixture, result.decisions, entry.language);
    expect(m).toContain(guard[1]);
    expect(m).toContain("Stop(Messages[" + guard[2] + "]");
    if (guard[2] === "TooManyFields") {
      expect(m).toContain("if Extra >= 0 then Stop");
      expect(m).toContain("state[Quoted] or state[AtStart]");
      expect(m).toContain("Columns = Width");
      expect(m).toContain("Surplus = List.Skip(Table.ColumnNames(Raw), Decisions[FieldCount])");
      expect(m).toContain("List.MatchesAny(Record.FieldValues(Record.SelectFields(row, Surplus))");
    }
  });
}

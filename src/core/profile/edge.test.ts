import { expect, it } from "vitest";
import { defaultRules, type Grid, type Cell, type Settings } from "../model";
import { clean, detectHeader, detectCulture } from "../rules";
import { numberValue } from "./numbers";

const options: Settings = {
  rules: { ...defaultRules, convertNumbers: true, convertDates: true },
  choices: {},
  headerRow: 1,
  dataLocale: "fr-FR",
};

function source(...rows: Cell[][]): Grid {
  return {
    sheet: "Sample",
    rows: rows.map((cells, i) => ({ cells, sourceRow: i + 1 })),
    width: rows[0]?.length ?? 0,
    date1904: false,
    missingFormulas: [],
    formulas: [],
  };
}

const s = (v: string): Cell => ({ t: "s", v });
const n = (v: number): Cell => ({ t: "n", v });

it("preserves arbitrary record keys and obeys column locks", () => {
  const grid = source(
    [s("__proto__"), s("constructor"), s("valueOf"), s("A")],
    [s("01000"), s("1,2"), s("2025-01-05"), s("13/04/2025")],
    [s("00001"), s("-3,4"), s("2025-10-12"), s("03/04/2025")],
  );
  const settings: Settings = {
    ...options,
    choices: { locks: { constructor: "keep", valueOf: "date" } as const, dateOrder: { A: "MDY" } },
  };
  const result = clean(grid, settings);
  expect(result.profile["__proto__"]?.kind).toBe("code");
  expect(result.output.rows[0]?.cells.map((c) => c?.t)).toEqual(["s", "s", "d", "s"]);
  expect(result.decisions.Dates).toEqual([{ Column: "valueOf", Order: "YMD", Separator: "-" }]);
  expect(result.flags).toContainEqual({
    column: "A",
    flag: "conversionBlocked",
    reason: "invalidDates",
    failing: [{ sourceRow: 2, value: "13/04/2025" }],
  });
  expect(grid.rows[1]?.cells[2]?.t).toBe("s");
});

it("handles strict grouping and rejects malformed or infinite numbers", () => {
  const invalid = ["1 2", "+2", "1.5", "2,", "5,5,5", "9".repeat(400), "1 00 200", ".3", "1e10"];
  for (const bad of invalid) {
    expect(numberValue(bad, "fr-FR")).toBeNull();
  }
  expect(numberValue("12\u00a0345\u202f678,1", "fr-FR")).toBe(12345678.1);
  expect(numberValue("-1,234.50", "en-US")).toBe(-1234.5);
  expect(numberValue("1,2.50", "en-US")).toBeNull();
  const grid = source([s("a"), s("b")], [s("1"), s("5")], [s("1 2"), s("3")]);
  const forced = clean(grid, {
    ...options,
    choices: { locks: { a: "number" }, numberColumns: [] },
  });
  expect(forced.flags).toEqual([
    {
      column: "a",
      flag: "conversionBlocked",
      reason: "invalidNumbers",
      failing: [{ sourceRow: 3, value: "1 2" }],
    },
  ]);
  expect(forced.output.rows[0]?.cells).toEqual([s("1"), s("5")]);
});

it("keeps irregular native columns untyped and handles a native and text date together", () => {
  const grid = source(
    [s("a"), s("b"), s("c"), s("d"), s("e")],
    [n(1), s("x"), { t: "d", v: "2025-01-01" }, null, s("01")],
    [s("13/04/2025"), { t: "b", v: false }, s("13/04/2025"), null, n(-1)],
    [null, null, null, null, null],
  );
  const rules = { ...options.rules, removeEmptyRows: false, removeEmptyColumns: false };
  const result = clean(grid, { ...options, rules });
  expect(result.profile.d).toEqual({ kind: "empty" });
  expect(result.profile.b?.kind).toBe("mixed");
  expect(result.output.rows.length).toBe(3);
  expect(result.output.rows[1]?.cells[2]).toEqual({ t: "d", v: "2025-04-13" });
  expect(result.output.rows[1]?.cells[0]).toEqual(s("13/04/2025"));
  expect(result.output.rows[0]?.cells[4]).toEqual(s("01"));
  expect(result.output.rows[1]?.cells[4]).toEqual(s("-1"));
  expect(result.flags).toContainEqual({ column: "e", flag: "leadingZeros" });
});

it("formats calendar and numeric headers without changing the typed originals", () => {
  const grid = source(
    [
      n(1.5),
      { t: "d", v: "2025-03-04" },
      { t: "d", v: "2025-04-01T18:30" },
      { t: "d", v: "2025-04-01T00:05:10" },
      { t: "b", v: true },
    ],
    [n(2), n(2), n(2), n(2), n(2)],
  );
  expect(detectHeader(grid)).toBe(1);
  const local = clean(grid, options);
  expect(local.output.columns).toEqual([
    "1,5",
    "04/03/2025",
    "01/04/2025 18:30:00",
    "01/04/2025 00:05:10",
    "true",
  ]);
  const us = clean(grid, { ...options, dataLocale: "en-US" });
  expect(us.output.columns).toEqual([
    "1.5",
    "3/4/2025",
    "4/1/2025 6:30:00 PM",
    "4/1/2025 12:05:10 AM",
    "true",
  ]);
  expect(us.decisions.OriginalHeader).toEqual(local.decisions.OriginalHeader);
});

it("rejects mixed separators, date layouts and impossible years", () => {
  const grid = source(
    [s("A"), s("B"), s("C")],
    [s("2025-01-01"), s("13.04.2025"), s("0000-02-01")],
    [s("15-04-2025"), s("15/04/2025"), s("2025-02-02")],
  );
  expect(clean(grid, options).flags.map((f) => f.reason)).toEqual(Array(3).fill("invalidDates"));
});

it("defaults to the interface locale without decisive cues", () => {
  const grid = source([s("1,234"), s("2"), s("13/04/2025"), s("04/13/2025")]);
  expect(detectCulture(grid, "fr")).toBe("fr-FR");
  expect(detectCulture(grid, "en")).toBe("en-US");
  expect(detectHeader(grid)).toBeNull();
  expect(detectHeader(source([null], [null]))).toBeNull();
});

it("keeps protected text, unknown ANSI substitutions and empty rows distinct", () => {
  const grid = source([s("Code"), s("a")], [s("001"), s("abc?")], [null, null]);
  const settings = {
    ...options,
    rules: { ...defaultRules, protectCodes: false, trimEdges: false },
  };
  const result = clean({ ...grid, encoding: "windows-1252" }, settings);
  expect(result.flags.map((f) => f.flag)).toEqual(["ansiQuestionMarks"]);
  expect(result.flags[0]?.note).not.toContain("U+");
  expect(result.counters.emptyRowsRemoved).toBe(1);
});

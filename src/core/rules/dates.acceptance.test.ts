import { expect, it } from "vitest";
import { loadGrid } from "../../test/oracles";
import { generateM } from "../export/m";
import { defaultRules, type Order, type Settings } from "../model";
import { clean } from ".";

const options: Settings = {
  headerRow: 1,
  dataLocale: "fr-FR",
  rules: { ...defaultRules, convertDates: true },
  choices: {},
};
function dates(order?: Order) {
  const choices = order ? { dateOrder: { "Date ambiguë": order } } : {};
  return clean(loadGrid("dates-1900.xlsx"), { ...options, choices });
}

it("A-DAT-1 A-DAT-7 A-DAT-8 A-DAT-9 rejects invalid, inconsistent and short dates", () => {
  const result = dates();
  for (const index of [1, 6, 7, 8]) {
    expect(result.output.rows.map((r) => r.cells[index]?.t)).toEqual(["s", "s", "s", "s"]);
  }
  expect(result.output.rows[1]?.cells[1]?.v).toBe("03/04/2025");
  expect(result.flags.find((f) => f.flag === "twoDigitYear")?.cells).toEqual([2, 3, 4, 5]);
  const blocked = result.flags.filter((f) => f.flag === "conversionBlocked");
  expect(blocked.map((f) => [f.reason, f.failing?.map((cell) => cell.value)])).toEqual([
    ["mixedDateOrders", ["13/04/2025", "04/13/2025"]],
    ["invalidDates", ["31/02/2025", "30/02/2024", "29/02/2025"]],
    ["invalidDates", ["2025-13-01"]],
  ]);
});

it("A-DAT-2 converts ambiguous dates only with an order", () => {
  expect(dates().output.rows.every((row) => row.cells[2]?.t === "s")).toBe(true);
  expect(dates("DMY").output.rows.map((row) => row.cells[2]?.v)).toEqual([
    "2025-04-03",
    "2025-06-05",
    "2025-08-07",
    "2025-03-02",
  ]);
  expect(dates("MDY").output.rows.map((row) => row.cells[2]?.v)).toEqual([
    "2025-03-04",
    "2025-05-06",
    "2025-07-08",
    "2025-02-03",
  ]);
});

it("N05 preserves the fictitious Excel day under a text lock and reports the M difference", () => {
  const column = "Date série";
  const choices = { locks: { [column]: "text" } } as const;
  const result = clean(loadGrid("dates-1900.xlsx"), { ...options, choices });
  expect(result.output.rows[2]?.cells[3]).toStrictEqual({ t: "s", v: "29/02/1900" });
  expect(result.output.rows[3]?.cells[3]?.v).toBe("01/03/1900");
  expect(result.flags).toContainEqual({ flag: "fictitiousDate", column, sourceRow: 4 });
  expect(result.flags).toContainEqual({ column, flag: "mNotEquivalent", reason: "fictitiousDate" });
  expect(generateM("dates-1900.xlsx", result.decisions, "fr")).toContain('Mask = "dd/MM/yyyy"');
  const us = clean(loadGrid("dates-1900.xlsx"), { ...options, choices, dataLocale: "en-US" });
  expect(us.output.rows[2]?.cells[3]?.v).toBe("02/29/1900");
  expect(result.powerQueryOverrides).toContainEqual({
    column,
    sourceRow: 4,
    reason: "fictitiousDate",
    m: { t: "s", v: "01/03/1900" },
  });
});

it("A-DAT-3 A-DAT-5 A-DAT-6 A-DAT-10 converts serials and preserves clock times", () => {
  // The lead verifies the displayed values and formats with Excel and Power Query.
  const result = dates();
  const column = (index: number) => result.output.rows.map((r) => r.cells[index]?.v);
  expect(column(3)).toEqual(["2025-04-03", "1900-02-28", 60, "1900-03-01"]);
  expect(result.output.rows[2]?.cells[3]).toEqual({ t: "n", v: 60, z: "dd/mm/yyyy" });
  expect(result.flags).toContainEqual({
    flag: "fictitiousDate",
    column: "Date série",
    sourceRow: 4,
  });
  expect(column(4)).toEqual([0.5, 0.25, 0.75, 1.5]);
  expect(result.output.rows.map((r) => r.cells[4]?.z)).toEqual([
    "hh:mm",
    "hh:mm",
    "hh:mm",
    "[h]:mm",
  ]);
  expect(result.decisions.Types.some((t) => t.Column === "Heure")).toBe(false);
  expect(column(5)[0]).toBe("2025-04-03T18:00");
  expect(result.powerQueryOverrides.map((x) => x.m?.v)).toEqual([
    "1900-03-01",
    "1899-12-31T12:00",
    "1899-12-31T06:00",
    "1899-12-31T18:00",
  ]);
});

it("A-DAT-4 preserves the 1904 calendar", () => {
  const grid = loadGrid("dates-1904.xlsx");
  expect(grid.date1904).toBe(true);
  expect(clean(grid, options).output.rows.map((row) => row.cells[1]?.v)).toEqual([
    "2025-04-03",
    "1904-01-01",
  ]);
});

it("A-DAT-3 keeps the fictitious day distinct from March 1 when removing duplicates", () => {
  const grid = loadGrid("dates-1900.xlsx");
  grid.width = 1;
  grid.rows = [
    { sourceRow: 1, cells: [{ t: "s", v: "Day" }] },
    ...[60, 60, 61].map((v, index) => ({
      sourceRow: index + 2,
      cells: [{ t: "n" as const, v, z: "m/d/yy" }],
    })),
  ];
  const result = clean(grid, { ...options, rules: { ...options.rules, removeDuplicates: true } });
  expect(result.output.rows.map((row) => row.cells[0]?.v)).toEqual([60, "1900-03-01"]);
  expect(result.powerQueryOverrides).toEqual([
    { column: "Day", sourceRow: 2, reason: "fictitiousDate", m: { t: "d", v: "1900-03-01" } },
  ]);
  expect(result.removedRows).toEqual([{ sourceRow: 3, reason: "duplicate", duplicateOf: 2 }]);
});

it("A-DAT-11 needs no order for symmetric values", () => {
  const grid = loadGrid("dates-1900.xlsx");
  for (const row of grid.rows.slice(1)) row.cells[2] = { t: "s", v: "05/05/2025" };
  const result = clean(grid, options);
  expect(result.output.rows.every((r) => r.cells[2]?.v === "2025-05-05")).toBe(true);
  expect(result.profile["Date ambiguë"]).toMatchObject({
    sameInBothOrders: 4,
    ambiguous: 0,
    needsChoice: false,
  });
});

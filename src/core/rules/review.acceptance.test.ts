import { expect, it } from "vitest";
import { nativeCell } from "../dates/serial";
import { defaultRules, type Cell, type Grid, type Settings } from "../model";
import { clean } from ".";

const settings: Settings = {
  headerRow: 1,
  dataLocale: "fr-FR",
  choices: {},
  rules: defaultRules,
};

function grid(...rows: Cell[][]): Grid {
  return {
    sheet: "Example",
    width: rows[0]?.length ?? 0,
    rows: rows.map((cells, i) => ({ cells, sourceRow: i + 1 })),
    missingFormulas: [],
    formulas: [],
    date1904: false,
  };
}

const s = (v: string): Cell => ({ t: "s", v });

it("SEC-003 bounds malformed and legitimate Excel formats to 255 characters", () => {
  const z = "[".repeat(10_000) + "yyyy";
  const start = performance.now();
  const result = nativeCell({ t: "n", v: 1, z }, false);
  expect(performance.now() - start).toBeLessThan(1000);
  expect(result).toStrictEqual({ t: "n", v: 1 });
  const time = nativeCell({ t: "n", v: 0.5, z: "hh:mm" + " ".repeat(1000) }, false);
  expect(time?.z).toHaveLength(255);
  expect(nativeCell({ t: "n", v: 2, z: '[Red]"days"_m0' }, false)?.t).toBe("n");
});

it("J6 reports two-digit years only with a strict majority of date-shaped entries", () => {
  const input = grid(
    [s("Minority"), s("Half"), s("Majority")],
    [s("12-34-56"), s("01/02/03"), s("01/02/03")],
    [s("other"), s("other"), s("13/04/2025")],
    [s("other"), null, s("other")],
  );
  expect(clean(input, settings).flags).toStrictEqual([
    { flag: "twoDigitYear", column: "Majority", cells: [2] },
  ]);
});

it("J8 honors text locks on negative and fractional numbers without integer codes", () => {
  const input = grid([s("A")], [{ t: "n", v: -1 }], [{ t: "n", v: 2.5 }]);
  const choices = { locks: { A: "text" } } as const;
  const result = clean(input, { ...settings, choices });
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([s("-1"), s("2,5")]);
  expect(result.decisions.Types).toStrictEqual([{ Column: "A", Type: "text" }]);
  expect(result.decisions.Codes).toStrictEqual([]);
  const us = clean(input, { ...settings, choices, dataLocale: "en-US" });
  expect(us.output.rows[1]?.cells[0]).toStrictEqual(s("2.5"));
});

it("J8 applies the final text type after duplicate removal, as in Power Query", () => {
  const input = grid([s("A")], [{ t: "n", v: -1 }], [s("-1")]);
  const result = clean(input, {
    ...settings,
    rules: { ...settings.rules, removeDuplicates: true },
    choices: { locks: { A: "text" } },
  });
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([s("-1"), s("-1")]);
  expect(result.counters.duplicatesRemoved).toBe(0);
});

it("J9 keeps seconds in the Power Query timeOfDay override", () => {
  const input = grid([s("A")], [{ t: "n", v: 45_296 / 86_400, z: "hh:mm:ss" }]);
  expect(clean(input, settings).powerQueryOverrides).toStrictEqual([
    {
      sourceRow: 2,
      column: "A",
      reason: "timeOfDay",
      m: { t: "d", v: "1899-12-31T12:34:56" },
    },
  ]);
});

it("J11 enables only the selected date column and respects locks and irregular rows", () => {
  const input = grid([s("A"), s("B")], [s("03/04/2025"), s("13/04/2025")]);
  const choices = { dateOrder: { A: "MDY" } } as const;
  const result = clean(input, { ...settings, choices });
  expect(result.output.rows[0]?.cells).toStrictEqual([
    { t: "d", v: "2025-03-04" },
    s("13/04/2025"),
  ]);
  const locked = clean(input, { ...settings, choices: { ...choices, locks: { A: "keep" } } });
  expect(locked.decisions.Dates).toStrictEqual([]);
  input.rows = input.rows.map((row) => ({ ...row, fields: row.sourceRow === 1 ? 2 : 3 }));
  expect(clean(input, { ...settings, choices }).decisions.Dates).toStrictEqual([]);
});

it("A-I18N-1 translates profile reasons and flag notes independently of the data locale", () => {
  const input = grid([s("A"), s("B")], [s("31/02/2025"), s("?cole")]);
  input.encoding = "windows-1252";
  const fr = clean(input, settings);
  const en = clean(input, settings, "en");
  expect(fr.profile.A?.reason).toBe("« 31/02/2025 » n'est pas une date");
  expect(en.profile.A?.reason).toBe('"31/02/2025" is not a date');
  expect(fr.flags[0]?.note).toContain("U+200B ligne 2");
  expect(en.flags[0]?.note).toContain("U+200B row 2");
  expect(en.decisions).toStrictEqual(fr.decisions);
});

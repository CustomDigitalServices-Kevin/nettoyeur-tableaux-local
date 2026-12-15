import { expect, it } from "vitest";
import { messages } from "../../i18n/messages";
import { nativeCell } from "../dates/serial";
import { exportCsv } from "../export/csv";
import { display } from "../display";
import { generateM } from "../export/m";
import { defaultRules, type Cell, type Grid, type Settings } from "../model";
import { readText } from "../read/text";
import { clean, detectHeader } from ".";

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

it("N01 keeps leading zeros beside native decimals and negatives until a number lock", () => {
  for (const v of [1.5, -1]) {
    const input = grid([s("A")], [s("01000")], [{ t: "n", v }]);
    const rules = { ...defaultRules, convertNumbers: true };
    const result = clean(input, { ...settings, rules });
    expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([
      s("01000"),
      s(v === 1.5 ? "1,5" : "-1"),
    ]);
    expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
    expect(result.decisions.Numbers).toStrictEqual([]);
    expect(result.decisions.Types).toStrictEqual([{ Column: "A", Type: "text" }]);
    const choices = { locks: { A: "number" } } as const;
    const forced = clean(input, { ...settings, rules, choices });
    expect(forced.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
    expect(forced.output.rows[0]?.cells[0]).toStrictEqual({ t: "n", v: 1000 });
    expect(generateM("a.xlsx", forced.decisions, "en")).toContain("AllowLeadingZeros = true");
  }
});

it("N01 retains source types beside leading zeros without numeric conversion", () => {
  const cells: Cell[] = [s("01000"), { t: "n", v: 1.5 }, { t: "n", v: -3 }];
  const input = grid([s("A")], ...cells.map((c) => [c]));
  for (const protectCodes of [true, false]) {
    const result = clean(input, { ...settings, rules: { ...defaultRules, protectCodes } });
    expect(result.output.rows.map((row) => row.cells[0])).toStrictEqual(cells);
    expect(result.decisions.Types).toEqual([]);
    expect(result.flags).not.toContainEqual({ column: "A", flag: "leadingZeros" });
  }
});

it("N01 excludes nonzero decimal measurements from M codes", () => {
  for (const value of ["01,50", "01,00000000000000000001"]) {
    const input = grid([s("Measure")], [s(value)], [s("N/A")]);
    const result = clean(input, settings);
    expect(result.decisions.Codes).toEqual([]);
    expect(result.decisions.Types).toEqual([{ Column: "Measure", Type: "text" }]);
  }
  expect(clean(grid([s("Measure")], [s("01000,00")]), settings).decisions.Codes).toEqual([
    { Column: "Measure", Width: null },
  ]);
});

it("N06 keeps source milliseconds in unlocked CSV and datetime values in M", () => {
  const v = 3600.756 / 86400;
  const input = grid(
    [s("Date"), s("Time")],
    [
      { t: "n", v: 46000 + v, z: "yyyy-mm-dd hh:mm:ss.00" },
      { t: "n", v, z: "hh:mm:ss.00" },
    ],
  );
  const result = clean(input, { ...settings, dataLocale: "en-US" });
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toBe(
    "Date,Time\r\n2025-12-09T01:00:00.756,01:00:00.756\r\n",
  );
  expect(result.decisions.Types).toEqual([{ Column: "Date", Type: "datetime" }]);
  expect(result.decisions.ColumnFormats).toEqual([{ Column: "Time", Mask: "hh:mm:ss.00" }]);
  expect(result.flags.some((f) => f.column === "Date")).toBe(false);
});

it("uses 24-hour clocks and drops hidden seconds without a text lock", () => {
  const input = grid(
    [s("Time")],
    [{ t: "n", v: 43185 / 86400, z: "hh:mm" }],
    [{ t: "n", v: 0.75, z: "h:mm AM/PM" }],
  );
  const result = clean(input, { ...settings, dataLocale: "en-US" });
  expect(result.output.rows.map((r) => display(r.cells[0], "en-US"))).toEqual(["11:59", "18:00"]);
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toBe("Time\r\n11:59\r\n18:00\r\n");
});

it("N01 checks new codes before Power Query applies a native number type", () => {
  const input = grid([s("A")], [{ t: "n", v: 42 }]);
  const result = clean(input, settings);
  expect(result.decisions.Numbers).toStrictEqual([]);
  expect(result.decisions.Types).toStrictEqual([{ Column: "A", Type: "number" }]);
  const script = generateM("a.xlsx", result.decisions, "en");
  expect(script).toContain("if LeadingZeros(v) then Stop(Messages[LeadingZeros](c))");
  expect(script).toContain("Table.TransformColumnTypes(CheckedNumbers,");
});

it("N01 preserves Excel zero padding next to fractional numbers", () => {
  const input = grid([s("A")], [{ t: "n", v: 42, z: "00000" }], [{ t: "n", v: -1.5 }]);
  const rules = { ...defaultRules, convertNumbers: true };
  const result = clean(input, { ...settings, rules });
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([s("00042"), s("-1,5")]);
  expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
  expect(result.decisions.Codes).toEqual([]);
});

it("N01 keeps differently padded codes before the final text conversion", () => {
  const input = grid(
    [s("A")],
    [{ t: "n", v: 42, z: "00000" }],
    [{ t: "n", v: 42 }],
    [{ t: "n", v: -1.5 }],
  );
  const rules = { ...defaultRules, removeDuplicates: true, convertNumbers: true };
  const result = clean(input, { ...settings, rules });
  expect(result.counters.duplicatesRemoved).toBe(0);
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([s("00042"), s("42"), s("-1,5")]);
});

it("N04 flags negative native integers beyond the safe range", () => {
  const result = clean(grid([s("A")], [{ t: "n", v: -9876543210987654 }]), settings);
  expect(result.flags).toContainEqual({ column: "A", flag: "precisionLimited", cells: [2] });
});

it("N02 distinguishes clocks, durations, precision and plain numbers before deduplication", () => {
  const input = grid(
    [s("A")],
    ...["[h]:mm", "hh:mm", "0.00", "hh:mm:ss", "[h]:mm", "h:mm"].map((z): Cell[] => [
      { t: "n", v: 1.5, z },
    ]),
  );
  const rules = { ...defaultRules, removeDuplicates: true };
  const result = clean(input, { ...settings, rules });
  expect(result.removedRows).toStrictEqual([
    { sourceRow: 6, reason: "duplicate", duplicateOf: 2 },
    { sourceRow: 7, reason: "duplicate", duplicateOf: 3 },
  ]);
  expect(result.counters.duplicatesCreatedByCleaning).toBe(0);
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    'A\r\n36:00\r\n12:00\r\n"1,5"\r\n12:00:00\r\n',
  );
  const script = generateM("a.xlsx", result.decisions, "en");
  expect(script).toContain("AmbiguousDuplicates = true");
  expect(script).toContain("NumericRows(Unique) < NumericRows(Buffered)");
});

it("N06 reopens a single French time column without losing the first measurement", () => {
  const z = "h:mm:ss.00";
  const input = grid(
    [s("Temps")],
    [{ t: "n", v: 3600.75 / 86400, z }],
    [{ t: "n", v: 3661.25 / 86400, z }],
  );
  for (const choices of [{}, { locks: { Temps: "text" } }] as const) {
    const bytes = exportCsv(clean(input, { ...settings, choices }), ";", true);
    const reopened = readText(bytes.buffer, {}).grid();
    expect(reopened.width).toBe(1);
    const output = clean(reopened, { ...settings, headerRow: detectHeader(reopened) }).output;
    expect(output.columns).toEqual(["Temps"]);
    expect(output.rows.map((row) => row.cells[0]?.v)).toEqual(["01:00:00,75", "01:01:01,25"]);
  }
});

it("N02 keeps different fractional precisions when the time value matches", () => {
  const input = grid(
    [s("A")],
    [{ t: "n", v: 0.5, z: "hh:mm:ss.00" }],
    [{ t: "n", v: 0.5, z: "hh:mm:ss.000" }],
  );
  const result = clean(input, { ...settings, rules: { ...defaultRules, removeDuplicates: true } });
  expect(result.counters.duplicatesFound).toBe(0);
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    'A\r\n"12:00:00,00"\r\n"12:00:00,000"\r\n',
  );
});

it("N05 locks native dates, times, durations and booleans as localized text", () => {
  const input = grid(
    [s("Day"), s("Time"), s("Flag"), s("Mixed")],
    [
      { t: "n", v: 46000, z: "m/d/yy" },
      { t: "n", v: 0.5, z: "hh:mm" },
      { t: "b", v: true },
      { t: "n", v: 1.5, z: "[h]:mm" },
    ],
    [null, null, { t: "b", v: false }, { t: "n", v: 46000.75, z: "dd/mm/yyyy hh:mm" }],
  );
  const choices = { locks: { Day: "text", Time: "text", Flag: "text", Mixed: "text" } } as const;
  const result = clean(input, { ...settings, choices });
  expect(result.output.rows.map((r) => r.cells)).toStrictEqual([
    [s("09/12/2025"), s("12:00"), s("VRAI"), s("36:00")],
    [null, null, s("FAUX"), s("09/12/2025 18:00")],
  ]);
  expect(result.decisions.Types).toStrictEqual(
    result.output.columns.map((Column) => ({ Column, Type: "text" })),
  );
  expect(result.powerQueryOverrides).toStrictEqual([]);
  const us = clean(input, { ...settings, choices, dataLocale: "en-US" });
  expect(us.output.rows[0]?.cells).toStrictEqual([
    s("12/09/2025"),
    s("12:00"),
    s("TRUE"),
    s("36:00"),
  ]);
  const script = generateM("a.xlsx", result.decisions, "en");
  expect(script).toContain('if v then "VRAI" else "FAUX"');
  expect(script).toContain("Date.ToText");
  expect(script).toContain('Mask = "hh:mm"');
});

it("N05 preserves explicit numeric date formats and displayed seconds under a text lock", () => {
  const input = grid(
    [s("A")],
    [{ t: "n", v: 46000, z: "yyyy-mm-dd" }],
    [{ t: "n", v: 46000.5, z: "dd/mm/yyyy hh:mm:ss" }],
  );
  const choices = { locks: { A: "text" } } as const;
  const result = clean(input, { ...settings, choices });
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([
    s("2025-12-09"),
    s("09/12/2025 12:00:00"),
  ]);
  expect(result.decisions.ColumnFormats).toBeUndefined();
  expect(result.flags).toContainEqual({
    column: "A",
    flag: "mNotEquivalent",
    reason: "mixedFormats",
  });
  expect(generateM("a.xlsx", result.decisions, "en")).toContain("{c, AsText}");
});

it("N06 keeps fractional seconds in CSV, text locks and Power Query decisions", () => {
  const input = grid(
    [s("A"), s("B")],
    [
      { t: "n", v: 3600.75 / 86400, z: "h:mm:ss.00" },
      { t: "n", v: 1 + 0.005 / 86400, z: "[h]:mm:ss.000" },
    ],
  );
  const result = clean(input, settings);
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toBe(
    'A,B\r\n"01:00:00,75","24:00:00,005"\r\n',
  );
  const script = generateM("a.xlsx", result.decisions, "fr");
  expect(script).toContain('Mask = "hh:mm:ss.00"');
  expect(script).toContain('Mask = "[h]:mm:ss.000"');
  expect(script).toContain("Ticks = Number.Round(Number.Abs(Days)");
  expect(script).toContain("Number.Mod(Ticks, Scale)");
  const choices = { locks: { A: "text", B: "text" } } as const;
  const us = clean(input, { ...settings, choices, dataLocale: "en-US" });
  expect(us.output.rows[0]?.cells).toStrictEqual([s("01:00:00.75"), s("24:00:00.005")]);
});

it("N02 selects the applicable Excel format section before deduplication", () => {
  const z = "[<1]hh:mm;[h]:mm";
  const input = grid(
    [s("A")],
    [{ t: "n", v: 1.5, z: "hh:mm" }],
    [{ t: "n", v: 1.5, z }],
    [{ t: "n", v: 0.5, z }],
  );
  const rules = { ...defaultRules, removeDuplicates: true };
  const result = clean(input, { ...settings, rules });
  expect(result.counters.duplicatesRemoved).toBe(0);
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n12:00\r\n36:00\r\n12:00\r\n",
  );
  expect(result.decisions.AmbiguousDuplicates).toBe(true);
  expect(display({ t: "n", v: -1.5, z: "hh:mm;[h]:mm" }, "fr-FR")).toBe("-36:00");
});

it("N05 omits hidden time from a date-only text lock and its M mask", () => {
  const input = grid([s("A")], [{ t: "n", v: 46000.75, z: "yyyy-mm-dd" }]);
  const choices = { locks: { A: "text" } } as const;
  const result = clean(input, { ...settings, choices });
  expect(result.output.rows[0]?.cells[0]).toStrictEqual(s("2025-12-09"));
  expect(generateM("a.xlsx", result.decisions, "fr")).toContain('Mask = "yyyy-MM-dd"');
});

it("N06 preserves requested zero fractions on unlocked datetimes in preview, CSV and M", () => {
  const z = "yyyy-mm-dd hh:mm:ss.00";
  const input = grid([s("A")], [{ t: "n", v: 46000 + 1 / 24, z }]);
  const result = clean(input, settings);
  const cell = result.output.rows[0]?.cells[0];
  expect(cell?.t).toBe("d");
  expect(display(cell, "fr-FR")).toBe("09/12/2025 01:00:00,00");
  expect(display(cell, "en-US")).toBe("12/09/2025 01:00:00.00");
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n2025-12-09T01:00:00.00\r\n",
  );
  const script = generateM("a.xlsx", result.decisions, "fr");
  expect(result.decisions.ColumnFormats).toBeUndefined();
  expect(script).toContain('Type = "datetime"');
});

it("N01 protects signed and decimal codes without blocking ordinary fractions", () => {
  const rules = { ...defaultRules, convertNumbers: true };
  for (const dataLocale of ["fr-FR", "en-US"] as const) {
    const decimal = dataLocale === "fr-FR" ? "," : ".";
    for (const code of ["01000" + decimal + "0", "-01000", "-01" + decimal + "5"]) {
      const input = grid([s("A")], [s(code)], [{ t: "n", v: 1.5 }]);
      const result = clean(input, { ...settings, dataLocale, rules });
      expect(result.output.rows[0]?.cells[0]).toStrictEqual(s(code));
      expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
      expect(result.decisions.Types).toStrictEqual([{ Column: "A", Type: "text" }]);
      const script = generateM("source.xlsx", result.decisions, "en");
      expect(script).toContain('Text.StartsWith(d, "-")');
      expect(script).toContain("Digits(Text.Middle(unsigned, 1, 1))");
      const choices = { locks: { A: "number" } } as const;
      const forced = clean(input, { ...settings, dataLocale, rules, choices });
      expect(forced.output.rows[0]?.cells[0]?.t).toBe("n");
      expect(forced.decisions.Numbers[0]?.AllowLeadingZeros).toBe(true);
    }
    const input = grid([s("A")], [s("-0" + decimal + "5")]);
    expect(clean(input, { ...settings, dataLocale, rules }).output.rows[0]?.cells[0]?.v).toBe(-0.5);
  }
});

it("N01 keeps codes from the selected Excel zero padding section distinct", () => {
  const input = grid(
    [s("A")],
    [{ t: "n", v: 42, z: "00000;-00000" }],
    [{ t: "n", v: 42 }],
    [{ t: "n", v: -1.5 }],
  );
  const rules = { ...defaultRules, removeDuplicates: true, convertNumbers: true };
  const result = clean(input, { ...settings, rules });
  expect(result.output.rows.map((r) => r.cells[0])).toStrictEqual([s("00042"), s("42"), s("-1,5")]);
  expect(result.flags).toContainEqual({ column: "A", flag: "leadingZeros" });
  expect(result.decisions.Codes).toEqual([]);
  const negative = grid([s("A")], [{ t: "n", v: -42, z: "00000;-00000" }]);
  expect(clean(negative, { ...settings, rules }).output.rows[0]?.cells[0]).toStrictEqual(
    s("-00042"),
  );
});

it("N05 preserves the 12-hour Excel clock under a text lock", () => {
  const input = grid(
    [s("A")],
    [{ t: "n", v: 0.75, z: "h:mm AM/PM" }],
    [{ t: "n", v: 0, z: "h:mm AM/PM" }],
    [{ t: "n", v: 0.5, z: "hh:mm:ss AM/PM" }],
  );
  const choices = { locks: { A: "text" } } as const;
  const result = clean(input, { ...settings, dataLocale: "en-US", choices });
  expect(result.output.rows.map((r) => r.cells[0]?.v)).toEqual([
    "6:00 PM",
    "12:00 AM",
    "12:00:00 PM",
  ]);
  const script = generateM("a.xlsx", result.decisions, "en");
  expect(result.flags).toContainEqual({
    column: "A",
    flag: "mNotEquivalent",
    reason: "mixedFormats",
  });
  const uniform = clean(grid([s("A")], [{ t: "n", v: 0.75, z: "h:mm AM/PM" }]), {
    ...settings,
    dataLocale: "en-US",
    choices,
  });
  expect(uniform.decisions.ColumnFormats).toEqual([{ Column: "A", Mask: "h:mm AM/PM" }]);
  expect(script).toContain('then " AM" else " PM"');
});

it("N02 N06 keeps consecutive midnights distinct when the rounded clocks match", () => {
  const z = "yyyy-mm-dd hh:mm:ss.000";
  const end: Cell = { t: "n", v: 46000 + 86399.9999 / 86400, z };
  const input = grid([s("A")], [{ t: "n", v: 46000, z }], [end], [end]);
  const result = clean(input, { ...settings, rules: { ...defaultRules, removeDuplicates: true } });
  expect(result.removedRows).toEqual([{ sourceRow: 4, reason: "duplicate", duplicateOf: 3 }]);
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n2025-12-09T00:00:00.000\r\n2025-12-10T00:00:00.000\r\n",
  );
});

it("N06 rounds the original Excel fraction only once at the hundredth boundary", () => {
  const z = "yyyy-mm-dd hh:mm:ss.00";
  const input = grid([s("A")], [{ t: "n", v: 46000 + 86399.9946 / 86400, z }]);
  const result = clean(input, settings);
  expect(display(result.output.rows[0]?.cells[0], "fr-FR")).toBe("09/12/2025 23:59:59,99");
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n2025-12-09T23:59:59.995\r\n",
  );
  const choices = { locks: { A: "text" } } as const;
  expect(clean(input, { ...settings, choices }).output.rows[0]?.cells[0]?.v).toBe(
    "2025-12-09 23:59:59,99",
  );
});

it("exports unlocked AM/PM timestamps as ISO 24-hour CSV fields", () => {
  const z = "yyyy-mm-dd h:mm:ss.00 AM/PM";
  const input = grid(
    [s("A")],
    [{ t: "n", v: 46000 + 46800.75 / 86400, z }],
    [{ t: "n", v: 46000 + 3600.75 / 86400, z }],
  );
  const result = clean(input, { ...settings, dataLocale: "en-US" });
  expect(display(result.output.rows[0]?.cells[0], "en-US")).toBe("12/09/2025 13:00:00.75");
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toBe(
    "A\r\n2025-12-09T13:00:00.75\r\n2025-12-09T01:00:00.75\r\n",
  );
});

it("N06 carries rounded fractional seconds into the next calendar day", () => {
  const z = "yyyy-mm-dd hh:mm:ss.00";
  const input = grid([s("A")], [{ t: "n", v: 46000.9999999884, z }]);
  const result = clean(input, settings);
  expect(display(result.output.rows[0]?.cells[0], "fr-FR")).toBe("10/12/2025 00:00:00,00");
  expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe(
    "A\r\n2025-12-09T23:59:59.999\r\n",
  );
  const choices = { locks: { A: "text" } } as const;
  const locked = clean(input, { ...settings, choices });
  expect(locked.output.rows[0]?.cells[0]).toStrictEqual(s("2025-12-10 00:00:00,00"));
  expect(generateM("a.xlsx", result.decisions, "en")).toContain("Date.AddDays(Date.From(v),");
  expect(generateM("a.xlsx", result.decisions, "en")).toContain(
    "if v is number then Number.Mod(v, 1)",
  );
});

it("N06 warns in both languages when M renders fractional times as text", () => {
  const input = grid(
    [s("A"), s("B")],
    [
      { t: "n", v: 0.5, z: "hh:mm:ss.00" },
      { t: "n", v: 46000.5, z: "yyyy-mm-dd hh:mm:ss.00" },
    ],
  );
  const result = clean(input, settings);
  expect(result.flags).toEqual([
    { column: "A", flag: "mNotEquivalent", reason: "fractionalTimeText" },
  ]);
  expect(result.powerQueryOverrides.map((x) => x.m)).toEqual([s("12:00:00,00")]);
  expect(messages.fr.fractionalTimeText).toContain("texte");
  expect(messages.en.fractionalTimeText).toContain("text");
  const choices = { locks: { A: "text", B: "text" } } as const;
  expect(clean(input, { ...settings, choices }).flags).toEqual([]);
});

it("N01 preserves numeric deduplication with code protection off (baseline regression)", () => {
  const input = grid([s("Quantity")], [{ t: "n", v: 42, z: "00000" }], [{ t: "n", v: 42 }]);
  for (const convertNumbers of [false, true]) {
    const rules = { ...defaultRules, protectCodes: false, removeDuplicates: true, convertNumbers };
    const result = clean(input, { ...settings, rules });
    expect(result.counters.duplicatesRemoved).toBe(1);
    expect(new TextDecoder().decode(exportCsv(result, ";", true))).toBe("Quantity\r\n42\r\n");
    expect(result.decisions.ColumnFormats).toBeUndefined();
  }
});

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

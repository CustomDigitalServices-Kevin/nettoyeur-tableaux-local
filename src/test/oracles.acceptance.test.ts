import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { clean, detectHeader } from "../core/rules";
import { generateM } from "../core/export/m";
import type { Counters } from "../core/model";
import flagList from "../../acceptance/expected/flags.json";
import { cases } from "./oracles";

it("covers every reference oracle", () => {
  const names = readdirSync("acceptance/expected").filter(
    (file) => file.endsWith(".json") && file !== "flags.json",
  );
  expect(cases.map(({ id }) => id + ".json").sort()).toStrictEqual(names.sort());
});

// Some oracles only include the counters active for that input. Missing counters must be zero.
const zeros: Partial<Counters> = {
  duplicatesCreatedByCleaning: 0,
  headersRenamed: 0,
  cellsCollapsed: 0,
  lineBreaksReplaced: 0,
  numbersConverted: 0,
  datesConverted: 0,
};

for (const entry of cases) {
  const { id, fixture, settings, expected, decisions, language } = entry;
  const group = fixture.startsWith("export-crm") ? "A-CRM-1 " : "";
  it(group + "exact engine result and decisions / " + id, () => {
    const source = entry.grid();
    expect(expected.fixture).toBe(fixture);
    expect(source.sheet).toBe(expected.sheet ?? null);
    expect(source.separator).toBe(expected.separator);
    if (source.encoding) {
      const suffix = source.bom
        ? " (BOM)"
        : source.fallback
          ? " (proposé après échec UTF-8 strict)"
          : "";
      expect(source.encoding + suffix).toBe(expected.encoding);
    }
    expect(detectHeader(source)).toBe(expected.headerRow);
    const result = clean(source, settings);
    for (const { flag } of result.flags) expect(Object.hasOwn(flagList.flags, flag)).toBe(true);
    expect(result).toStrictEqual({
      profileRows: expected.profileRows,
      profile: expected.profile,
      output: expected.output,
      removedRows: expected.removedRows,
      counters: { ...zeros, ...expected.counters },
      flags: expected.flags,
      powerQueryOverrides: expected.powerQueryOverrides ?? [],
      decisions,
    });
    expect(JSON.stringify(result.decisions)).toBe(JSON.stringify(decisions));
  });

  // The lead executes these same bytes with run-bench.py and checks the Excel output separately.
  it("A-M-1 " + group + "replays the engine decisions byte for byte / " + id, () => {
    const result = clean(entry.grid(), settings);
    expect(expected.mustMatchPowerQuery).toBe(true);
    const script = generateM(fixture, result.decisions, language);
    expect(script).not.toMatch(/[\u2013\u2014\u2019\u201c\u201d]/u);
    expect(script).not.toContain("\r");
    expect(Buffer.from(script)).toStrictEqual(readFileSync("acceptance/reference-m/" + id + ".m"));
  });
}

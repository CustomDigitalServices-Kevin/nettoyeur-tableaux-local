import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadGrid } from "../../test/oracles";
import { defaultRules } from "../model";
import { clean } from "../rules";
import { countPrefixes, exportCsv, protectedCells } from "./csv";

function injection(trimEdges: boolean) {
  return clean(loadGrid("injection.xlsx", "Injection"), {
    rules: { ...defaultRules, trimEdges },
    headerRow: 1,
    dataLocale: "fr-FR",
    choices: {},
  });
}

// The lead repeats check-csv-injection.ps1 in Excel FR before publication.
for (const trimEdges of [true, false]) {
  const name = trimEdges ? "injection-trim.csv" : "injection-sans-trim.csv";
  it("A-INJ-2 A-INJ-5 A-INJ-6 A-INJ-7 exact bytes and 12 protected cells for " + name, () => {
    const result = injection(trimEdges);
    const bytes = exportCsv(result, ";", true);
    expect(Buffer.from(bytes)).toEqual(readFileSync("acceptance/expected/csv/" + name));
    expect(countPrefixes(result.output)).toBe(12);
    const csv = new TextDecoder().decode(bytes);
    expect(csv).toContain("I9;-45,00;8\r\n");
    expect(csv).toContain("I2;+33612345678;12,5\r\n");
    expect(csv).toContain("I1;'=1+1;-45\r\n");
  });
}

it("A-INJ-7 protects twelve cells with the comma delimiter and French decimals", () => {
  const result = injection(true);
  const bytes = exportCsv(result, ",", true);
  expect(Buffer.from(bytes)).toEqual(
    readFileSync("acceptance/expected/csv/injection-trim-virgule.csv"),
  );
  const cells = protectedCells(result.output);
  expect(cells).toHaveLength(12);
  for (const sourceRow of [13, 14, 15, 17]) {
    expect(cells).toContainEqual({ sourceRow, column: "Texte" });
  }
  for (const sourceRow of [16, 18, 19]) {
    expect(cells).not.toContainEqual({ sourceRow, column: "Texte" });
  }
});

it("A-INJ-7 counts each cell once across multiple pieces and includes headers", () => {
  const result = injection(true);
  result.output.columns = ["a;=1"];
  result.output.rows = [{ sourceRow: 8, cells: [{ t: "s", v: "=x;+1;@a,＝1" }] }];
  expect(protectedCells(result.output)).toEqual([
    { sourceRow: null, column: "a;=1" },
    { sourceRow: 8, column: "a;=1" },
  ]);
  const csv = new TextDecoder().decode(exportCsv(result, "|", true));
  expect(csv).toBe("a;'=1\r\n'=x;+1;'@a,'＝1\r\n");
});

it("CE2 checks each foreign separator on its own, so a decimal comma hides no formula", () => {
  const result = injection(true);
  result.output.columns = ["Libellé"];
  result.output.rows = [
    { sourceRow: 2, cells: [{ t: "s", v: "Tarif;+1,2+3;EUR" }] },
    { sourceRow: 3, cells: [{ t: "s", v: "Prix;+1,5;EUR" }] },
  ];
  expect(protectedCells(result.output)).toEqual([{ sourceRow: 2, column: "Libellé" }]);
  const csv = new TextDecoder().decode(exportCsv(result, "|", true));
  expect(csv).toContain("Tarif;'+1,2+3;EUR\r\nPrix;+1,5;EUR\r\n");
});

it("A-INJ-3 leaves text unchanged on opt-out", () => {
  const csv = new TextDecoder().decode(exportCsv(injection(false), ";", false));
  expect(csv).toContain("I1;=1+1;-45\r\n");
  expect(csv).toContain("I5;\tcmd;4\r\n");
  expect(csv).not.toContain("'");
});

it("A-INJ-2 protects full-width forms and headers and quotes by the chosen separator", () => {
  const result = injection(true);
  result.output.columns = ["@name", "a,b", "a;b", "C", "D"];
  result.output.rows = [
    {
      sourceRow: 2,
      cells: ["＋2", "－5", "＠name", "+1\u202f000", "+1\u00a0000"].map((v) => ({ t: "s", v })),
    },
  ];
  expect(countPrefixes(result.output)).toBe(4);
  expect(new TextDecoder().decode(exportCsv(result, ",", true))).toBe(
    "'@name,\"a,b\",a;b,C,D\r\n'＋2,'－5,'＠name,+1\u202f000,+1\u00a0000\r\n",
  );
});

it("A-DAT-5 A-DAT-6 emits ISO dates, wall times, durations and locale numbers", () => {
  const result = injection(false);
  result.decisions.Culture = "en-US";
  result.output.columns = [
    "Date",
    "Time",
    "Duration",
    "Minutes",
    "Seconds",
    "Partial",
    "Cost",
    "Note",
  ];
  result.output.rows = [
    {
      sourceRow: 2,
      cells: [
        { t: "d", v: "2025-04-03T18:00" },
        { t: "n", v: 0.5, z: "hh:mm" },
        { t: "n", v: 1.5, z: "[h]:mm" },
        { t: "n", v: 0.5, z: "[m]:ss" },
        { t: "n", v: -0.5, z: "[s]" },
        { t: "n", v: 0.25, z: "hh:mm:ss" },
        { t: "n", v: 12.5 },
        null,
      ],
    },
  ];
  const csv = new TextDecoder().decode(exportCsv(result, ",", true));
  expect(csv).toContain("2025-04-03T18:00,12:00,36:00,720:00,-43200,06:00:00,12.5,\r\n");
});

it("ES14 names the CSV column when a numeric value cannot be serialized", () => {
  const result = injection(false);
  result.output.columns = ["Cost"];
  result.output.rows = [{ sourceRow: 2, cells: [{ t: "n", v: NaN }] }];
  expect(() => exportCsv(result, ",", true)).toThrow(
    expect.objectContaining({ code: "export", details: ["csv", "Cost"] }),
  );
});

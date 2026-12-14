import { expect, it } from "vitest";
import body from "../../../acceptance/reference-m/corps.m?raw";
import { cases } from "../../test/oracles";
import { clean } from ".";
import { characters, collapse, trimEdges } from "./text";

it.each(cases.filter(({ fixture }) => fixture === "unicode.xlsx"))(
  "A-UNI-1 A-UNI-2 A-UNI-3 A-UNI-4 A-UNI-5 A-UNI-6 A-UNI-7 $id",
  ({ grid, expected, settings, decisions }) => {
    // The lead replays the generated M on the same fixtures in Power Query.
    const result = clean(grid(), settings);
    expect(result.output).toEqual(expected.output);
    expect(result.removedRows).toEqual([{ sourceRow: 22, reason: "emptyRow" }]);
    expect(result.counters).toEqual(expected.counters);
    expect(result.decisions).toEqual(decisions);
    expect(body).toContain("Text.Trim(Text.Remove(v, Invisible), Blanks)");
  },
);

it("A-UNI-8 matches the M lists code point by code point", () => {
  for (const [name, codes] of Object.entries(characters)) {
    const line = body.split("\n").find((s) => s.startsWith("    " + name + " = "));
    const values = Array.from((line ?? "").matchAll(/"(?: |#\(([A-F0-9]{4})\))"/gu), (m) =>
      m[1] ? Number.parseInt(m[1], 16) : 32,
    );
    expect(values).toEqual(codes);
    for (const code of codes) {
      const blank = String.fromCodePoint(code);
      expect(trimEdges(blank + "x" + blank)).toBe("x");
      expect(trimEdges("a" + blank + "b")).toBe(name === "Invisible" ? "ab" : "a" + blank + "b");
    }
  }
  expect(collapse("1\u202f000 a\u00a0  b")).toBe("1\u202f000 a b");
});

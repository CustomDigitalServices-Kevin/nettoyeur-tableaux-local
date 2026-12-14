import { expect, it } from "vitest";
import { display } from "./display";

it("A-DAT-10 displays typed dates in the data locale", () => {
  expect(display({ t: "d", v: "2025-04-03" }, "fr-FR")).toBe("03/04/2025");
  expect(display({ t: "d", v: "2025-04-03T18:00" }, "en-US")).toBe("04/03/2025 18:00");
  expect(display({ t: "n", v: 12.5 }, "fr-FR")).toBe("12,5");
  expect(display({ t: "s", v: "001" }, "en-US")).toBe("001");
  expect(display(null, "en-US")).toBe("");
});

it("A-DAT-5 displays durations beyond a day without wrapping hours", () => {
  expect(display({ t: "n", v: 0.5, z: "hh:mm" }, "fr-FR")).toBe("12:00");
  expect(display({ t: "n", v: 1.5, z: "[h]:mm" }, "en-US")).toBe("36:00");
});

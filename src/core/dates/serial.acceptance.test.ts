import { expect, it } from "vitest";
import { dateToSerial, nativeCell, serialToDate } from "./serial";

it("A-DAT-3 A-DAT-4 A-DAT-10 maps raw serials without display strings or local offsets", () => {
  expect([59, 60, 61, 45750].map((n) => serialToDate(n, false))).toEqual([
    "1900-02-28",
    null,
    "1900-03-01",
    "2025-04-03",
  ]);
  expect(serialToDate(44288, true)).toBe("2025-04-03");
  expect(serialToDate(0, true)).toBe("1904-01-01");
  expect(serialToDate(60, true)).toBe("1904-03-01");
  expect(nativeCell({ t: "n", v: 60, z: "m/d/yy" }, false)).toEqual({
    t: "n",
    v: 60,
    z: "dd/mm/yyyy",
  });
  expect(nativeCell({ t: "n", v: 45750, z: "m/d/yy" }, false)).toEqual({ t: "d", v: "2025-04-03" });
  expect(dateToSerial("1900-02-28")).toBe(59);
  expect(dateToSerial("1900-03-01")).toBe(61);
  for (const n of [-1, NaN, 2958466]) expect(serialToDate(n, false)).toBeNull();
});

it("A-DAT-5 A-DAT-6 preserves durations, seconds, midnight and fractional days", () => {
  const read = (v: number, z?: string) => nativeCell({ t: "n", v, ...(z ? { z } : {}) }, false);
  expect(read(1.5, "[h]:mm")).toEqual({ t: "n", v: 1.5, z: "[h]:mm" });
  expect(read(0.5, "hh:mm")).toEqual({ t: "n", v: 0.5, z: "hh:mm" });
  expect(read(0.25, "h:mm")).toEqual({ t: "n", v: 0.25, z: "hh:mm" });
  expect(read(1.5, "[m]")).toEqual({ t: "n", v: 1.5, z: "[m]" });
  expect(read(1.5 / 86400, "dd/mm/yyyy hh:mm:ss.000")?.v).toBe("1899-12-31T00:00:01.500");
  expect(read(45750.75, "dd/mm/yyyy hh:mm")?.v).toBe("2025-04-03T18:00");
  expect(read(45750, "dd/mm/yyyy hh:mm")?.v).toBe("2025-04-03T00:00");
  expect(read(45750 + 1 / 86400, "yyyy-mm-dd")?.v).toBe("2025-04-03T00:00:01");
  expect(dateToSerial("2025-04-03T18:00")).toBe(45750.75);
  expect(read(5, '[Red]0 "days"')).toEqual({ t: "n", v: 5 });
  expect(read(5)).toEqual({ t: "n", v: 5 });
  expect(nativeCell(null, false)).toBeNull();
  expect(nativeCell({ t: "s", v: "12/12" }, false)).toEqual({ t: "s", v: "12/12" });
});

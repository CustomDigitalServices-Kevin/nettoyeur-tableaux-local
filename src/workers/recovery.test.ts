import { expect, it, vi } from "vitest";
import { limitedFlags } from "../core/flags";
import { clean } from "../core/rules";
import { defaultRules, type Grid } from "../core/model";
import { createQueue } from "./queue";
import { page, processRequest } from "./session";

const open = (file: File) => processRequest({ type: "open", file, options: {}, language: "en" });

it("ES2 keeps the last successful settings, page and export after a failed clean", async () => {
  const first = await open(new File(["Name\n Alice "], "contacts.csv"));
  if (first.type !== "preview") throw Error(first.type);
  const { settings } = first.preview;
  // Simulate a programming fault while evaluating a rule.
  const broken = {
    ...settings,
    get rules(): never {
      throw Error("private diagnostic");
    },
  };
  const error = await processRequest({ type: "clean", settings: broken });
  expect(error).toStrictEqual({ type: "error", code: "clean", details: [], settings });
  expect(await processRequest({ type: "page", index: 0 })).toStrictEqual({
    type: "page",
    page: first.preview.page,
  });
  const result = await processRequest({
    type: "export",
    format: "csv",
    options: { language: "en", log: false, confirmed: false, separator: ",", protect: true },
  });
  if (result.type !== "download") throw Error(result.type);
  expect(await result.data.text()).toContain("Alice");
});

for (const [code, error] of [
  ["changed", new DOMException("file was modified", "NotReadableError")],
  ["memory", new RangeError("allocation failed")],
  ["internal", new TypeError("private diagnostic")],
] as const) {
  it("ES3 logs and reports " + code + " without a stack", async () => {
    const file = new File(["Name"], "data.csv");
    // Simulate an OS read failure before parsing.
    vi.spyOn(file, "arrayBuffer").mockRejectedValueOnce(error);
    const logger = vi.spyOn(console, "error");
    try {
      expect(await open(file)).toStrictEqual({ type: "error", code, details: [] });
      expect(logger).toHaveBeenCalled();
    } finally {
      logger.mockRestore();
    }
  });
}

it("ES16 recovers from a failed postMessage and processes the next request", async () => {
  // The first reply cannot be cloned by the browser.
  const send = vi.fn().mockImplementationOnce(() => {
    throw new DOMException("clone", "DataCloneError");
  });
  const enqueue = createQueue(send);
  await enqueue({ type: "page", index: 0 });
  expect(send).toHaveBeenLastCalledWith({ type: "error", code: "worker", details: [] });
  await enqueue({ type: "open", file: new File([], "x.csv"), options: {}, language: "fr" });
  expect(send).toHaveBeenLastCalledWith({ type: "error", code: "empty", details: [] });
});

it("SEC-004 caps 10,000 hidden rows and never substitutes an empty source row", () => {
  const grid: Grid = {
    sheet: "Data",
    width: 1,
    date1904: false,
    formulas: [],
    missingFormulas: [],
    rows: Array.from({ length: 10_000 }, (_, i) => ({
      hidden: true,
      sourceRow: i + 1,
      cells: [{ t: "n", v: i }],
    })),
  };
  const result = clean(grid, {
    rules: defaultRules,
    headerRow: null,
    choices: {},
    dataLocale: "en-US",
  });
  const flags = limitedFlags(result.flags);
  expect(flags.filter((item) => item.flag === "hiddenRow")).toHaveLength(101);
  expect(flags).toContainEqual({ flag: "hiddenRow", column: null, omitted: 9900 });
  expect(() => page({ ...grid, rows: [] }, result, 0)).toThrow("internal");
});

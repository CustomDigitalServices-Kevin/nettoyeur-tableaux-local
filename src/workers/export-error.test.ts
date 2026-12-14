import { expect, it, vi } from "vitest";
import { processRequest } from "./session";

// Simulate a workbook-wide writer failure with no failing cell information.
vi.mock("xlsx", async (original) => {
  const library = await original<typeof import("xlsx")>();
  return {
    ...library,
    write: () => {
      throw Error("unexpected writer failure");
    },
  };
});

it("R15 returns only the format when the XLSX writer cannot name a column", async () => {
  const file = new File(["Name\nAlice"], "data.csv");
  const reply = await processRequest({ type: "open", file, options: {}, language: "en" });
  expect(reply.type).toBe("preview");
  const response = await processRequest({
    type: "export",
    format: "xlsx",
    options: { language: "en", log: false, confirmed: false, separator: ",", protect: true },
  });
  expect(response).toStrictEqual({ type: "error", code: "export", details: ["xlsx"] });
});

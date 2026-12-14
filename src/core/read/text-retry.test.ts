import { expect, it, vi } from "vitest";
import { readFile } from "./index";

// A small cell budget reproduces, on five records, a semicolon file over the budget.
vi.mock("../limits", async (original) => {
  const actual = await original<typeof import("../limits")>();
  return { limits: { ...actual.limits, cells: 10 } };
});

it("R9 keeps a cell budget refusal instead of reopening with a separator that has fewer fields", async () => {
  const input = "a;b;c\n1,5;2;3\n4,5;5;6\n7,5;8;9\n1,5;2;3\n";
  const data = new TextEncoder().encode(input).buffer;
  await expect(readFile("export.csv", data).then((book) => book.grid())).rejects.toMatchObject({
    code: "cells",
  });
});

// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultRules, type Grid, type Settings } from "../core/model";
import { clean } from "../core/rules";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { messages } from "../i18n/messages";
import type { Preview, Request, Response } from "../workers/protocol";
import { App } from "./App";

// Control the timing of worker replies to exercise intermediate UI states without a browser worker.
const requests: Request[] = [];
let reply: (response: Response) => void;
let crash: (error: Error) => void;
let startupError: Error | undefined;
vi.mock("../workers/cleaner.worker?worker&inline", () => ({
  default: class {
    onmessage?: (message: { data: Response }) => void;
    onerror?: (error: Error) => void;
    terminate = vi.fn();

    constructor() {
      if (startupError) throw startupError;
      reply = (data) => {
        act(() => this.onmessage?.({ data }));
      };
      crash = (error) => {
        act(() => this.onerror?.(error));
      };
    }

    postMessage(request: Request) {
      requests.push(request);
    }
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  startupError = undefined;
  requests.length = 0;
  history.replaceState(null, "", "/");
});

function start() {
  history.replaceState(null, "", "/?lang=fr");
  render(
    <LocaleProvider>
      <App />
    </LocaleProvider>,
  );
}

function opened(): Preview {
  start();
  reply({ type: "ready" });
  fireEvent.click(screen.getByTestId("example"));
  const grid: Grid = {
    sheet: null,
    date1904: false,
    width: 1,
    missingFormulas: [],
    formulas: [],
    rows: Array.from({ length: 28 }, (_, index) => ({
      sourceRow: index + 1,
      cells: [{ t: "s", v: index === 0 ? "Start" : "01/02/2025" }],
    })),
  };
  const settings: Settings = {
    choices: {},
    rules: defaultRules,
    dataLocale: "fr-FR",
    headerRow: 1,
  };
  const result = clean(grid, settings);
  const preview: Preview = {
    ...result,
    settings,
    columns: result.output.columns,
    total: result.output.rows.length,
    page: { index: 0, before: grid.rows.slice(1, 26), after: result.output.rows.slice(0, 25) },
    firstRow: 1,
    sourceRows: grid.rows.length,
    headerPreview: grid.rows.slice(0, 3),
    missingFormulas: [],
    sheet: null,
    sheets: [],
    options: { encoding: "windows-1252" },
    fallback: true,
    invalidLine: 4,
    truncatedLog: 0,
    prefixes: 0,
    irregularRows: [],
    flags: [{ flag: "irregularRow", column: null, sourceRow: 3 }],
  };
  reply({ type: "preview", preview });
  return preview;
}

it("A-I18N-1 WCAG 2.5.3 starts each language button name with its visible label", () => {
  start();
  for (const lang of ["fr", "en"]) {
    const button = screen.getByRole("button", { name: new RegExp("^" + lang.toUpperCase()) });
    expect(button.textContent).toBe(lang.toUpperCase());
    expect(button.lang).toBe(lang);
  }
});

it("ES2 ES6 restores the applied header and retains the preview when cleaning fails", () => {
  const { settings } = opened();
  const header = screen.getByTestId("header");
  fireEvent.change(header, { target: { value: "2" } });
  fireEvent.blur(header);
  expect(requests.at(-1)).toMatchObject({ type: "clean", settings: { headerRow: 2 } });
  reply({ type: "error", code: "clean", details: [], settings });
  expect(screen.getByTestId<HTMLInputElement>("header").value).toBe("1");
  expect(screen.getByRole("alert").textContent).toContain(messages.fr.error_clean);
  expect(screen.getByTestId("preview").textContent).toContain("01/02/2025");
});

it("ES6 disables source, switches, review, pagination and upload while working", () => {
  opened();
  fireEvent.click(screen.getByTestId("rule-trimEdges"));
  for (const key of ["header", "rule-trimEdges", "irregular-confirm", "file", "export-m"]) {
    const input = screen.getByTestId(key);
    expect(input.closest("fieldset[disabled], :disabled")).toBeTruthy();
  }
  expect(screen.getByText(messages.fr.next).closest("fieldset[disabled], :disabled")).toBeTruthy();
  expect(screen.getByTestId("cancel").closest("fieldset[disabled], :disabled")).toBeNull();
});

it("J11 changes only the chosen date column and leaves the global switch off", () => {
  opened();
  fireEvent.change(screen.getByTestId("order-Start"), { target: { value: "DMY" } });
  expect(requests.at(-1)).toMatchObject({
    type: "clean",
    settings: { choices: { dateOrder: { Start: "DMY" } }, rules: { convertDates: false } },
  });
});

it("SEC-004 shows the omitted count separately from the visible alerts", () => {
  const preview = opened();
  const flags = Array.from({ length: 100 }, (_, i) => ({
    flag: "hiddenRow" as const,
    column: null,
    sourceRow: i + 2,
  }));
  reply({
    type: "preview",
    preview: { ...preview, flags: [...flags, { flag: "hiddenRow", column: null, omitted: 9900 }] },
  });
  expect(screen.getAllByRole("listitem")).toHaveLength(101);
  expect(screen.getByTestId("flags").textContent).toContain("et 9900 autres");
  expect(screen.getByTestId("flags").textContent).toContain("(10000)");
});

it("refreshes translated notes without changing the source culture", () => {
  const preview = opened();
  fireEvent.click(screen.getByTestId("lang-en"));
  expect(requests.at(-1)).toMatchObject({
    type: "clean",
    language: "en",
    settings: preview.settings,
  });
  reply({
    type: "preview",
    preview: {
      ...preview,
      flags: [{ flag: "irregularRow", column: null, note: "Shifted amount" }],
      profile: { Start: { kind: "dateText", reason: "Mixed date orders" } },
    },
  });
  expect(screen.getByTestId("flags").textContent).toContain("Shifted amount");
  expect(screen.getByText("Mixed date orders")).toBeDefined();
});

it("ES10 ES14 reports a CSV line and excerpt or export format and column", () => {
  opened();
  reply({ type: "error", code: "corrupt", details: ["3", "<bad>"] });
  expect(screen.getByRole("alert").textContent).toContain("Ligne du fichier 3");
  expect(screen.getByRole("alert").textContent).toContain("<bad>");
  reply({ type: "error", code: "export", details: ["xlsx", "Name"] });
  expect(screen.getByRole("alert").textContent).toMatch(/xlsx.*Name/i);
});

it("R8 R14 ES11 distinguishes file lines from CSV records and allows a UTF-16 retry", () => {
  opened();
  expect(screen.getByText(/Windows-1252.*Ligne du fichier 4/)).toBeDefined();
  expect(screen.getByTestId("preview").textContent).toContain("Enregistrement");
  const initial = requests[0];
  if (initial?.type !== "open") throw new Error("Missing file request");
  fireEvent.change(screen.getByTestId("encoding"), { target: { value: "utf-8" } });
  reply({ type: "error", code: "encoding", details: ["utf-16le"] });
  expect(screen.getByRole("alert").textContent).toContain("UTF-16LE");
  fireEvent.change(screen.getByTestId("encoding"), { target: { value: "utf-16le" } });
  expect(requests.at(-1)).toMatchObject({ type: "open", options: { encoding: "utf-16le" } });
  const retry = requests.at(-1);
  expect(retry?.type === "open" && retry.file).toBe(initial.file);
});

it("R9 allows a delimiter retry on the same file with its chosen encoding", () => {
  opened();
  fireEvent.change(screen.getByTestId("encoding"), { target: { value: "utf-8" } });
  reply({ type: "error", code: "corrupt", details: ["1", '"Ville",Note;interne'] });
  fireEvent.change(screen.getByTestId("separator"), { target: { value: "," } });
  const retry = requests.at(-1);
  const first = requests[0];
  if (first?.type !== "open" || retry?.type !== "open") throw Error("Missing file request");
  expect(retry.file).toBe(first.file);
  expect(retry.options).toStrictEqual({ encoding: "utf-8", separator: "," });
});

it("R13 identifies a null character by file line and position", () => {
  start();
  reply({ type: "error", code: "corrupt", details: ["2", "7", "nul"] });
  expect(screen.getByRole("alert").textContent).toMatch(/Ligne du fichier 2.*position 7.*nul/);
});

it("R1 identifies workbook inconsistencies without treating them as CSV excerpts", () => {
  start();
  const details = ["Clients", "4 / 3", "xlsx"];
  reply({ type: "error", code: "corrupt", details });
  expect(screen.getByRole("alert").textContent).toMatch(/Feuille Clients.*4 \/ 3/);
  reply({ type: "error", code: "corrupt", details: ["Archives", "relation", "xlsx"] });
  expect(screen.getByRole("alert").textContent).toMatch(/Archives.*introuvable/);
});

it("R7 recommends saving unsupported archives again in Excel", () => {
  for (const labels of Object.values(messages)) {
    expect(labels.error_unsupported).toContain("Excel");
    expect(labels.error_unsupported).toContain(".xlsx");
  }
});

it("R12 explains source addresses and distinguishes expansion from excessive input length", () => {
  start();
  reply({ type: "error", code: "longCells", details: ["Clients!B4"] });
  expect(screen.getByRole("alert").textContent).toMatch(/fichier source.*Clients!B4/);
  reply({ type: "error", code: "escapedCells", details: ["C5"] });
  expect(screen.getByRole("alert").textContent).toMatch(/échappement.*fichier source.*C5/);
});

it("A-ERR-4 reports both the measured size and the file budget in megabytes", () => {
  start();
  reply({ type: "error", code: "size", details: ["40000000"] });
  expect(screen.getByRole("alert").textContent).toMatch(/40 Mo.*33,55.*Mo/);
});

it("ES13 recovers from a render exception without losing language selection", () => {
  const preview = opened();
  // Deliberately break a view model to exercise React's error boundary.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const broken = {
    ...preview,
    get columns(): string[] {
      throw new Error("broken preview");
    },
  };
  reply({ type: "preview", preview: broken });
  expect(screen.getByRole("alert").textContent).toContain(messages.fr.error_internal);
  fireEvent.click(screen.getByText(messages.fr.restart));
  reply({ type: "ready" });
  expect(screen.getByTestId("example").textContent).toBe(messages.fr.example);
});

for (const stage of ["startup", "runtime"]) {
  it("ES16 logs the " + stage + " failure without exposing details to the UI", () => {
    // Capture the terminal diagnostic without printing the intentional failure.
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new Error("private diagnostic");
    if (stage === "startup") startupError = error;
    start();
    if (stage === "runtime") crash(error);
    expect(logged).toHaveBeenCalledWith(error);
    expect(screen.getByRole("alert").textContent).toContain(messages.fr.error_worker);
    expect(screen.getByRole("alert").textContent).not.toContain(error.message);
  });
}

it("CE1 sends the exact sheet name when two names differ only by consecutive spaces", () => {
  start();
  reply({ type: "ready" });
  reply({ type: "sheets", sheets: ["Ventes 2026", "Ventes  2026"] });
  const options = Array.from(screen.getByTestId("sheet").querySelectorAll("option"));
  expect(options.slice(1).map((option) => option.getAttribute("value"))).toEqual([
    "Ventes 2026",
    "Ventes  2026",
  ]);
  fireEvent.change(screen.getByTestId("sheet"), { target: { value: "Ventes  2026" } });
  expect(requests.at(-1)).toMatchObject({ type: "select", sheet: "Ventes  2026" });
});

it("R9 CE3 keeps the separator choice when a text file exceeds a budget", () => {
  start();
  reply({ type: "ready" });
  fireEvent.click(screen.getByTestId("example"));
  expect(screen.queryByTestId("separator")).toBeNull();
  reply({ type: "error", code: "cells", details: ["2000019"] });
  expect(screen.getByTestId("separator")).toBeDefined();
  fireEvent.change(screen.getByTestId("separator"), { target: { value: "\t" } });
  expect(requests.at(-1)).toMatchObject({ type: "open", options: { separator: "\t" } });
});

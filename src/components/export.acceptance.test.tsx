// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clean } from "../core/rules";
import { defaultRules, type Cell, type Grid, type Settings } from "../core/model";
import type { Preview, Request } from "../workers/protocol";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { ExportPanel } from "./ExportPanel";
import { AlertList } from "./Flags";
import { messages } from "../i18n/messages";

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
});

function preview(value: Cell = { t: "n", v: 2 }): Preview {
  const source: Grid = {
    sheet: "Data",
    date1904: false,
    width: 1,
    missingFormulas: ["A3"],
    formulas: ["A3"],
    rows: [
      { sourceRow: 1, cells: [{ t: "s", v: "Amount" }] },
      { sourceRow: 2, cells: [value] },
      { sourceRow: 3, cells: [null] },
    ],
  };
  const settings: Settings = {
    choices: {},
    rules: defaultRules,
    dataLocale: "fr-FR",
    headerRow: 1,
  };
  const result = clean(source, settings);
  return {
    ...result,
    settings,
    columns: result.output.columns,
    total: result.output.rows.length,
    page: { index: 0, before: source.rows.slice(1), after: result.output.rows },
    firstRow: 1,
    sourceRows: 3,
    headerPreview: source.rows,
    missingFormulas: source.missingFormulas,
    sheet: source.sheet,
    sheets: ["Data"],
    options: {},
    fallback: false,
    truncatedLog: 4,
    prefixes: 12,
    protectedCells: Array.from({ length: 12 }, (_, i) => ({
      sourceRow: i + 2,
      column: "Amount",
    })),
    irregularRows: [],
  };
}

for (const language of ["fr", "en"] as const) {
  it("N06 warns before exporting fractional times to M in " + language, () => {
    history.replaceState(null, "", "/?lang=" + language);
    const requests: Request[] = [];
    render(
      <LocaleProvider>
        <ExportPanel
          preview={preview({ t: "n", v: 0.5, z: "hh:mm:ss.00" })}
          busy={false}
          send={(request) => requests.push(request)}
        />
      </LocaleProvider>,
    );
    const panel = screen.getByTestId("export-m").parentElement;
    expect(panel?.textContent).toContain(messages[language].fractionalTimeText);
    expect(requests).toEqual([]);
  });
}

it("A-FX-5 A-FX-6 A-OUT-2 A-LOG-1 warns before enabling downloads", async () => {
  history.replaceState(null, "", "/?lang=fr");
  const requests: Request[] = [];
  render(
    <LocaleProvider>
      <ExportPanel
        preview={preview()}
        busy={false}
        send={(request) => {
          requests.push(request);
        }}
      />
    </LocaleProvider>,
  );
  expect(screen.getByText(/autres feuilles, la mise en forme et les formules/)).toBeDefined();
  expect(screen.getByText(/Ctrl\+T/)).toBeDefined();
  expect(screen.getByText(/4 entrées non listées/)).toBeDefined();
  expect(screen.getByText(/A3/)).toBeDefined();
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(3);
  for (const button of buttons) expect(button.hasAttribute("disabled")).toBe(true);
  await userEvent.click(screen.getByTestId("formula-confirm"));
  for (const button of buttons) await userEvent.click(button);
  expect(requests.map((request) => request.type === "export" && request.options.confirmed)).toEqual(
    [true, true, true],
  );
});

it("A-INJ-2 A-INJ-3 A-INJ-6 A-INJ-7 lists protected CSV cells and risks", async () => {
  history.replaceState(null, "", "/?lang=en");
  const requests: Request[] = [];
  render(
    <LocaleProvider>
      <ExportPanel
        preview={preview()}
        busy={false}
        send={(request) => {
          requests.push(request);
        }}
      />
    </LocaleProvider>,
  );
  expect(screen.getByText(/12 cells protected/)).toBeDefined();
  expect(screen.getByTestId("protected-cells").textContent).toContain("Amount");
  expect(screen.getByTestId("protected-cells").textContent).toContain("13");
  expect(screen.getByText(/OWASP.*Prefer XLSX/)).toBeDefined();
  await userEvent.click(screen.getByTestId("formula-confirm"));
  await userEvent.click(screen.getByTestId("protect"));
  expect(screen.queryByTestId("protected-cells")).toBeNull();
  expect(screen.getByText(/Protection is off/)).toBeDefined();
  await userEvent.click(screen.getByTestId("export-csv"));
  expect(requests[0]).toMatchObject({
    type: "export",
    format: "csv",
    options: { protect: false, language: "en", separator: ";" },
  });
});

it.each(["fr", "en"] as const)("A-M-3 explains why only M needs a header in %s", (lang) => {
  history.replaceState(null, "", "/?lang=" + lang);
  const data = preview();
  data.settings.headerRow = null;
  data.missingFormulas = [];
  const requests: Request[] = [];
  render(
    <LocaleProvider>
      <ExportPanel
        preview={data}
        busy={false}
        send={(request) => {
          requests.push(request);
        }}
      />
    </LocaleProvider>,
  );
  expect(screen.getByText(messages[lang].error_noHeader)).toBeDefined();
  expect(screen.getByTestId("export-m").hasAttribute("disabled")).toBe(true);
  expect(screen.getByTestId("export-csv").hasAttribute("disabled")).toBe(false);
  expect(screen.getByTestId("export-xlsx").hasAttribute("disabled")).toBe(false);
});

it("R10 shows omitted references for errors, conversions and missing formulas", () => {
  history.replaceState(null, "", "/?lang=fr");
  const data = preview();
  data.missingFormulas = Array.from({ length: 100 }, (_, i) => "B" + String(i + 2));
  data.omittedFormulas = 900;
  const cells = Array.from({ length: 100 }, (_, i) => ({ sourceRow: i + 2, value: "#N/A" }));
  const requests: Request[] = [];
  render(
    <LocaleProvider>
      <AlertList
        flags={[
          { flag: "errorValues", column: "A", cells, omittedReferences: 9900 },
          { flag: "conversionBlocked", column: "C", failing: cells, omittedReferences: 42 },
        ]}
      />
      <ExportPanel
        preview={data}
        busy={false}
        send={(request) => {
          requests.push(request);
        }}
      />
    </LocaleProvider>,
  );
  for (const n of [9900, 900, 42]) {
    expect(document.body.textContent).toContain("et " + String(n) + " autres");
  }
});

it("A-INJ-7 A-LOG-1 updates the log when CSV protection is disabled", async () => {
  history.replaceState(null, "", "/?lang=fr");
  const data = preview();
  data.prefixes = 150;
  data.protectedCells = Array.from({ length: 100 }, (_, i) => ({
    column: "Text",
    sourceRow: i + 2,
  }));
  data.truncatedLogWithoutProtection = 0;
  const requests: Request[] = [];
  render(
    <LocaleProvider>
      <ExportPanel
        preview={data}
        busy={false}
        send={(request) => {
          requests.push(request);
        }}
      />
    </LocaleProvider>,
  );
  const protectedList = screen.getByTestId("protected-cells");
  expect(protectedList.textContent).toContain("et 50 autres");
  expect(screen.getByText(/4 entrées non listées/)).toBeDefined();
  await userEvent.click(screen.getByTestId("protect"));
  expect(screen.queryByText(/4 entrées non listées/)).toBeNull();
});

it("A-HDR-9 A-DAT-12 R6 shows range, excluded cells and conversion reasons", () => {
  history.replaceState(null, "", "/?lang=fr");
  render(
    <LocaleProvider>
      <AlertList
        flags={[
          {
            column: null,
            flag: "outsideDimension",
            declaredRange: "B3:B4",
            cellsRange: "B3:C5",
            cellsOutside: 4,
          },
          { column: "Montant", flag: "conversionBlocked", reason: "precision" },
          { column: "Date", flag: "conversionBlocked", reason: "before1900" },
        ]}
      />
    </LocaleProvider>,
  );
  expect(document.body.textContent).toMatch(/B3:B4.*B3:C5.*4.*Réenregistrez.*Excel/);
  expect(document.body.textContent).toMatch(/Montant.*précision/);
  expect(document.body.textContent).toMatch(/Date.*1900/);
});

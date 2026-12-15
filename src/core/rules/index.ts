import type { Counters, FlagName, Grid, Language, Result, Row, Settings } from "../model";
import { diagnostics } from "../profile/diagnostics";
import { decisions } from "./headers";
import { prepare, prune } from "./rows";
import { asText, protect } from "./codes";
import { processColumn } from "./columns";
import { ansiWarning } from "./notes";

export { detectCulture } from "../profile/numbers";
export { detectHeader } from "./headers";

function initialize(grid: Grid, settings: Settings): Result {
  const counters: Counters = {
    emptyRowsRemoved: 0,
    emptyColumnsRemoved: 0,
    cellsTrimmed: 0,
    codesRecomposed: 0,
    duplicatesFound: 0,
    duplicatesRemoved: 0,
    duplicatesCreatedByCleaning: 0,
    headersRenamed: 0,
    cellsCollapsed: 0,
    lineBreaksReplaced: 0,
    numbersConverted: 0,
    datesConverted: 0,
  };
  return {
    decisions: decisions(grid, settings, counters),
    counters,
    output: { columns: [], rows: [] },
    profile: Object.create(null) as Result["profile"],
    profileRows: 0,
    flags: [],
    removedRows: [],
    powerQueryOverrides: [],
  };
}

function priority(flag: FlagName) {
  if (flag === "dateOrderChoiceRequired") return 0;
  if (flag === "codeColumn") return 1;
  return 2;
}

function filterOverrides(result: Result, rows: Row[]) {
  if (!result.powerQueryOverrides.length) return;
  const kept = new Set(rows.map((r) => r.sourceRow));
  result.powerQueryOverrides = result.powerQueryOverrides.filter((x) => kept.has(x.sourceRow));
}

export function clean(grid: Grid, settings: Settings, language: Language = "fr"): Result {
  const messages = diagnostics[language];
  const result = initialize(grid, settings);
  const rows = prepare(grid, result, settings);
  const textAfterDuplicates = protect(rows, result, settings, messages);
  const { data, retained } = prune(rows, grid, result, settings, new Set(textAfterDuplicates));
  for (const i of textAfterDuplicates) asText(data, i, result);
  const irregular = new Set<number>();
  for (const warning of result.flags) {
    if (warning.flag === "irregularRow" && warning.sourceRow) irregular.add(warning.sourceRow);
  }
  const blocked = irregular.size > 0 && !settings.choices.irregularRowsConfirmed;
  const header = grid.rows.find((row) => row.sourceRow === settings.headerRow);
  const headerFields = header?.fields ?? grid.rows[0]?.fields ?? grid.width;
  const context = {
    grid,
    result,
    settings,
    data,
    irregular,
    blocked,
    headerFields,
    formulas: new Set(grid.formulas),
    messages,
  };
  for (const i of retained) {
    const name = result.decisions.ColumnNames[i] ?? "";
    result.output.columns.push(name);
    processColumn(context, i, name);
  }
  ansiWarning(grid, rows, result, messages);
  if (grid.outsideDimension) {
    result.flags.push({ column: null, flag: "outsideDimension", ...grid.outsideDimension });
  }
  result.profile = { ...result.profile };
  result.output.rows = data.map(({ sourceRow, cells }) => ({
    sourceRow,
    cells: retained.map((i) => cells[i] ?? null),
  }));
  filterOverrides(result, data);
  result.flags.sort((a, b) => priority(a.flag) - priority(b.flag));
  return result;
}

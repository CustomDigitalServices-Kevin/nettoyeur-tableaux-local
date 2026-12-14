import { CleanerError, defaultRules } from "../core/model";
import type { Book, Grid, Language, Result, Settings } from "../core/model";
import { previewFlags } from "../core/flags";
import { limits } from "../core/limits";
import { readFile } from "../core/read";
import { clean, detectHeader, detectCulture } from "../core/rules";
import { exportCsv, protectedCells } from "../core/export/csv";
import { exportXlsx, truncatedLog } from "../core/export/xlsx";
import { generateM } from "../core/export/m";
import { pageSize, type Request, type Response } from "./protocol";

let book: Book | undefined;
let grid: Grid | undefined;
let result: Result | undefined;
let name = "";

let applied: Settings | undefined;
let language: Language = "fr";

function original(source: Grid, sourceRow: number) {
  const row = source.rows[sourceRow - (source.rows[0]?.sourceRow ?? 1)];
  if (row?.sourceRow !== sourceRow) throw new CleanerError("internal", [String(sourceRow)]);
  return row;
}

export function page(source: Grid, current: Result, index: number) {
  const offset = index * pageSize;
  const after = current.output.rows.slice(offset, offset + pageSize);
  const before = after.map(({ sourceRow }) => original(source, sourceRow));
  return { index, before, after };
}

function update(source: Grid, settings: Settings, locale = language): Response {
  const next = clean(source, settings, locale);
  const { profile, counters, decisions, profileRows, output } = next;
  const flags = previewFlags(next.flags);
  const protectedList = protectedCells(output);
  const { missingFormulas } = source;
  const firstRow = source.rows[0]?.sourceRow ?? 1;
  const start = Math.max(0, (settings.headerRow ?? firstRow) - firstRow - 2);
  const preview = {
    profile,
    counters,
    flags,
    decisions,
    profileRows,
    settings,
    firstRow,
    sourceRows: source.rows.length,
    columns: output.columns,
    total: output.rows.length,
    page: page(source, next, 0),
    headerPreview: source.rows.slice(start, start + 6),
    irregularRows: flags
      .filter((flag) => flag.flag === "irregularRow")
      .slice(0, 5)
      .flatMap(({ sourceRow }) => (sourceRow ? original(source, sourceRow) : [])),
    missingFormulas: missingFormulas.slice(0, 100),
    omittedFormulas: Math.max(0, missingFormulas.length - 100),
    options:
      source.encoding && source.separator
        ? { encoding: source.encoding, separator: source.separator }
        : {},
    fallback: source.fallback ?? false,
    ...(source.invalidLine ? { invalidLine: source.invalidLine } : {}),
    sheet: source.sheet,
    sheets: book?.sheets ?? [],
    truncatedLog: truncatedLog(next, { missingFormulas, protectedCells: protectedList }),
    truncatedLogWithoutProtection: truncatedLog(next, { missingFormulas, protectedCells: [] }),
    prefixes: protectedList.length,
    protectedCells: protectedList.slice(0, 100),
  };
  result = next;
  applied = settings;
  language = locale;
  return { type: "preview", preview };
}

function select(current: Book, locale: Language, sheet?: string) {
  grid = undefined;
  result = undefined;
  applied = undefined;
  grid = current.grid(sheet);
  return update(
    grid,
    {
      rules: defaultRules,
      choices: {},
      headerRow: detectHeader(grid),
      dataLocale: detectCulture(grid, locale),
    },
    locale,
  );
}

function download(
  source: Grid,
  current: Result,
  request: Extract<Request, { type: "export" }>,
): Response {
  const { format, options } = request;
  if (source.missingFormulas.length && !options.confirmed) throw new CleanerError("formulas");
  const { language, separator, log, protect } = options;
  const stem = name.replace(/\.[^.]+$/, "") + (language === "fr" ? "-nettoye" : "-cleaned");
  const part =
    format === "m"
      ? generateM(name, current.decisions, language)
      : format === "csv"
        ? exportCsv(current, separator, protect)
        : exportXlsx(current, language, log, {
            sheet: source.sheet,
            firstColumn: source.firstColumn ?? 0,
            headerRow: applied?.headerRow ?? null,
            missingFormulas: source.missingFormulas,
            protectedCells: protect ? protectedCells(current.output) : [],
          });
  const mime = {
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv;charset=utf-8",
    m: "text/plain;charset=utf-8",
  };
  return {
    type: "download",
    name: stem + "." + format,
    data: new Blob([part], { type: mime[format] }),
  };
}

async function handle(request: Request): Promise<Response> {
  if (request.type === "open") {
    book = undefined;
    grid = undefined;
    result = undefined;
    applied = undefined;
    name = request.file.name;
    if (request.file.size > limits.size) {
      throw new CleanerError("size", [String(request.file.size)]);
    }
    book = await readFile(name, await request.file.arrayBuffer(), request.options);
    if (book.sheets.length > 1) return { type: "sheets", sheets: book.sheets };
    return select(book, request.language);
  }
  if (request.type === "select" && book) return select(book, request.language, request.sheet);
  if (!grid) throw new CleanerError("empty");
  if (request.type === "clean") return update(grid, request.settings, request.language);
  if (!result) throw new CleanerError("empty");
  if (request.type === "page") return { type: "page", page: page(grid, result, request.index) };
  if (request.type === "export") return download(grid, result, request);
  throw new CleanerError("sheet");
}

export async function processRequest(request: Request): Promise<Response> {
  try {
    return await handle(request);
  } catch (error) {
    console.error(error);
    const { code, details } = classify(request, error);
    if (request.type === "clean" && applied) {
      return { type: "error", code, details, settings: applied };
    }
    return { type: "error", code, details };
  }
}

function classify(request: Request, error: unknown) {
  if (error instanceof CleanerError) return error;
  if (error instanceof RangeError) return new CleanerError("memory");
  if (
    (error instanceof Error || error instanceof DOMException) &&
    ["NotFoundError", "NotReadableError"].includes(error.name)
  ) {
    return new CleanerError("changed");
  }
  if (request.type === "clean") return new CleanerError("clean");
  if (request.type === "export") return new CleanerError("export", [request.format]);
  return new CleanerError("internal");
}

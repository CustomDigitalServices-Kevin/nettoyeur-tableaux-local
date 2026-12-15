export type Language = "fr" | "en";
export type Culture = "fr-FR" | "en-US";
export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
export type Separator = ";" | "," | "\t" | "|";
export type Order = "DMY" | "MDY" | "YMD";

export type Cell =
  | { t: "s" | "d"; v: string; z?: string; fraction?: number }
  | { t: "n"; v: number; z?: string }
  | { t: "b"; v: boolean; z?: string }
  | { t: "e"; v: string; z?: string }
  | null;

export interface Row {
  sourceRow: number;
  cells: Cell[];
  hidden?: boolean;
  fields?: number;
}

export interface DimensionWarning {
  declaredRange: string;
  cellsRange: string;
  cellsOutside: number;
}

export interface ProtectedCell {
  column: string;
  sourceRow: number | null;
}

export interface ExportContext {
  /** Source sheet name, null for a text file: prefixes the source addresses of export errors. */
  sheet?: string | null;
  firstColumn?: number;
  headerRow?: number | null;
  missingFormulas?: string[];
  protectedCells?: ProtectedCell[];
}

export interface Grid {
  outsideDimension?: DimensionWarning;
  sheet: string | null;
  firstColumn?: number;
  rows: Row[];
  width: number;
  date1904: boolean;
  missingFormulas: string[];
  formulas: string[];
  encoding?: Encoding;
  bom?: boolean;
  fallback?: boolean;
  invalidLine?: number;
  separator?: Separator;
  skippedLines?: number;
}

export interface ReadOptions {
  encoding?: Encoding;
  separator?: Separator;
}

export interface Book {
  sheets: string[];
  grid: (sheet?: string) => Grid;
}

export const defaultRules = {
  trimEdges: true,
  removeEmptyRows: true,
  removeEmptyColumns: true,
  protectCodes: true,
  removeDuplicates: false,
  harmonizeHeaders: false,
  collapseInnerSpaces: false,
  replaceInnerLineBreaks: false,
  convertNumbers: false,
  convertDates: false,
};
export type Rules = typeof defaultRules;

export interface Choices {
  dateOrder?: Record<string, Order>;
  numberColumns?: string[];
  irregularRowsConfirmed?: boolean;
  locks?: Record<string, "keep" | "text" | "number" | "date">;
}
export interface Settings {
  headerRow: number | null;
  dataLocale: Culture;
  rules: Rules;
  choices: Choices;
}

export type Kind =
  | "empty"
  | "text"
  | "code"
  | "numberText"
  | "number"
  | "dateText"
  | "date"
  | "time"
  | "dateTime"
  | "boolean"
  | "incoherent"
  | "mixed";
export interface Profile {
  kind: Kind;
  because?: string[];
  reason?: string;
  note?: string;
  locale?: Culture;
  date1904?: boolean;
  errorValues?: number;
  proposedOrder?: Order | null;
  needsChoice?: boolean;
  dmyOnly?: number;
  mdyOnly?: number;
  ambiguous?: number;
  sameInBothOrders?: number;
}

export type FlagName =
  | "codeColumn"
  | "leadingZeros"
  | "possibleCode"
  | "mixedColumn"
  | "conversionBlocked"
  | "dateOrderChoiceRequired"
  | "errorValues"
  | "precisionLimited"
  | "fictitiousDate"
  | "irregularRow"
  | "ansiQuestionMarks"
  | "mNotEquivalent"
  | "twoDigitYear"
  | "hiddenRow"
  | "probableTotalRow"
  | "outsideDimension";
export type Difference =
  | "codeWidths"
  | "timeOfDay"
  | "fictitiousDate"
  | "fractionalTimeText"
  | "mixedFormats"
  | "ambiguousDuplicates";
export interface Failure {
  sourceRow: number;
  value: string;
}
export interface Flag extends Partial<DimensionWarning> {
  flag: FlagName;
  column: string | null;
  reason?:
    Difference | "invalidNumbers" | "invalidDates" | "mixedDateOrders" | "before1900" | "precision";
  note?: string;
  sourceRow?: number;
  proposedOrder?: Order | null;
  cells?: number[] | Failure[] | { sourceRow: number; column: string }[];
  failing?: Failure[];
  numbers?: number;
  texts?: number;
  count?: number;
  fields?: number;
  expectedFields?: number;
  confirmed?: boolean;
  omitted?: number;
  omittedReferences?: number;
}
export interface Override {
  sourceRow: number;
  column: string;
  m: Cell;
  reason: Difference;
}
export interface RemovedRow {
  sourceRow: number;
  reason: "emptyRow" | "duplicate";
  duplicateOf?: number;
}
export interface Counters {
  emptyRowsRemoved: number;
  emptyColumnsRemoved: number;
  cellsTrimmed: number;
  codesRecomposed: number;
  duplicatesFound: number;
  duplicatesRemoved: number;
  duplicatesCreatedByCleaning: number;
  headersRenamed: number;
  cellsCollapsed: number;
  lineBreaksReplaced: number;
  numbersConverted: number;
  datesConverted: number;
}

export type Header = string | number | boolean | null | { $date: string } | { $datetime: string };
export type MType = "text" | "number" | "date" | "datetime" | "logical";
export interface Decisions {
  Source: "xlsx" | "csv";
  Sheet: string | null;
  Delimiter: Separator | null;
  Encoding: number | null;
  FieldCount: number | null;
  RowsBeforeHeader: number;
  OriginalHeader: Header[];
  ColumnNames: string[];
  TrimEdges: boolean;
  ReplaceLineBreaks: boolean;
  CollapseSpaces: boolean;
  Codes: { Column: string; Width: number | null }[];
  RemoveEmptyRows: boolean;
  EmptyColumns: string[];
  RemoveDuplicates: boolean;
  Culture: Culture;
  Numbers: { Column: string; Culture: Culture; AllowLeadingZeros?: boolean }[];
  Dates: { Column: string; Order: Order; Separator: string }[];
  Types: { Column: string; Type: MType; AllowLeadingZeros?: boolean }[];
  ColumnFormats?: { Column: string; Mask: string }[];
  AmbiguousDuplicates?: boolean;
}

export interface Table {
  columns: string[];
  rows: Row[];
}
export interface Result {
  profileRows: number;
  profile: Record<string, Profile>;
  output: Table;
  removedRows: RemovedRow[];
  counters: Counters;
  flags: Flag[];
  powerQueryOverrides: Override[];
  decisions: Decisions;
}

export type ErrorCode =
  | "unsupported"
  | "encrypted"
  | "corrupt"
  | "empty"
  | "size"
  | "cells"
  | "ratio"
  | "expanded"
  | "sheet"
  | "longCells"
  | "escapedCells"
  | "noHeader"
  | "formulas"
  | "export"
  | "encoding"
  | "dimensions"
  | "memory"
  | "changed"
  | "internal"
  | "worker"
  | "clean";
export class CleanerError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly details: string[] = [],
    cause?: unknown,
  ) {
    super(code, { cause });
  }
}

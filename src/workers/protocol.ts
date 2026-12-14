import type {
  ErrorCode,
  Language,
  ProtectedCell,
  ReadOptions,
  Result,
  Row,
  Separator,
  Settings,
} from "../core/model";

export type Format = "xlsx" | "csv" | "m";
export interface ExportOptions {
  language: Language;
  protect: boolean;
  separator: Separator;
  log: boolean;
  confirmed: boolean;
}

export type Request =
  | { type: "open"; file: File; options: ReadOptions; language: Language }
  | { type: "select"; sheet: string; language: Language }
  | { type: "clean"; settings: Settings; language?: Language }
  | { type: "page"; index: number }
  | { type: "export"; format: Format; options: ExportOptions };

export const pageSize = 25;
export interface Page {
  index: number;
  before: Row[];
  after: Row[];
}
export interface Preview extends Omit<Result, "output" | "removedRows" | "powerQueryOverrides"> {
  page: Page;
  settings: Settings;
  columns: string[];
  sourceRows: number;
  firstRow: number;
  total: number;
  headerPreview: Row[];
  irregularRows: Row[];
  missingFormulas: string[];
  options: ReadOptions;
  fallback: boolean;
  invalidLine?: number;
  sheet: string | null;
  sheets: string[];
  truncatedLog: number;
  truncatedLogWithoutProtection?: number;
  prefixes: number;
  protectedCells?: ProtectedCell[];
  omittedFormulas?: number;
}
export type Response =
  | { type: "ready" }
  | { type: "sheets"; sheets: string[] }
  | { type: "preview"; preview: Preview }
  | { type: "page"; page: Page }
  | { type: "download"; name: string; data: Blob }
  | { type: "error"; code: ErrorCode; details: string[]; settings?: Settings };

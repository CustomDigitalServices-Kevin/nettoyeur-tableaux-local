import {
  CleanerError,
  type Counters,
  type ExportContext,
  type Flag,
  type FlagName,
  type Language,
  type Result,
} from "../model";
import { protectedCells } from "./csv";
import { limitedFlags } from "../flags";
import { limits } from "../limits";

type Label = Record<Language, string>;
const counters: Record<keyof Counters, Label> = {
  emptyRowsRemoved: { fr: "Lignes vides retirées", en: "Empty rows removed" },
  emptyColumnsRemoved: { fr: "Colonnes vides retirées", en: "Empty columns removed" },
  cellsTrimmed: { fr: "Cellules nettoyées", en: "Cells trimmed" },
  codesRecomposed: { fr: "Codes recomposés", en: "Reconstructed codes" },
  duplicatesFound: { fr: "Doublons détectés", en: "Duplicates found" },
  duplicatesRemoved: { fr: "Doublons retirés", en: "Duplicates removed" },
  duplicatesCreatedByCleaning: {
    fr: "Doublons créés par le nettoyage",
    en: "Duplicates created by cleaning",
  },
  headersRenamed: { fr: "En-têtes renommés", en: "Headers renamed" },
  cellsCollapsed: { fr: "Cellules avec espaces réduits", en: "Cells with collapsed spaces" },
  lineBreaksReplaced: {
    fr: "Cellules avec sauts de ligne remplacés",
    en: "Cells with line breaks replaced",
  },
  numbersConverted: { fr: "Nombres convertis", en: "Numbers converted" },
  datesConverted: { fr: "Dates converties", en: "Dates converted" },
};
const flags: Record<FlagName, Label> = {
  codeColumn: { fr: "Code protégé", en: "Protected code" },
  leadingZeros: { fr: "Zéros initiaux détectés", en: "Leading zeros detected" },
  possibleCode: { fr: "Code possible", en: "Possible code" },
  mixedColumn: { fr: "Types mélangés", en: "Mixed types" },
  conversionBlocked: { fr: "Conversion bloquée", en: "Conversion blocked" },
  dateOrderChoiceRequired: { fr: "Ordre des dates à choisir", en: "Choose date order" },
  errorValues: { fr: "Erreurs conservées en texte", en: "Errors kept as text" },
  precisionLimited: { fr: "Précision limitée", en: "Limited precision" },
  fictitiousDate: { fr: "Date fictive", en: "Fictitious date" },
  irregularRow: { fr: "Ligne irrégulière", en: "Irregular row" },
  ansiQuestionMarks: {
    fr: "Caractères potentiellement perdus en ANSI",
    en: "Potential ANSI character loss",
  },
  mNotEquivalent: { fr: "Écart avec Power Query", en: "Power Query difference" },
  twoDigitYear: { fr: "Année à deux chiffres", en: "Two-digit year" },
  hiddenRow: { fr: "Ligne masquée", en: "Hidden row" },
  outsideDimension: {
    fr: "Plage de feuille incomplète. Réenregistrez le fichier dans Excel.",
    en: "Incomplete sheet range. Save the file again in Excel.",
  },
  probableTotalRow: { fr: "Ligne de total probable", en: "Probable total row" },
};

const keys = Object.keys(counters) as (keyof Counters)[];
type Entry = (string | number | null)[];

function references(flag: Flag) {
  return flag.cells ?? flag.failing;
}

// Use offsets rather than allocating a row for each of up to a million references.
function dimensions(result: Result, context: ExportContext) {
  const formulas = context.missingFormulas ?? [];
  const protectedList = context.protectedCells ?? protectedCells(result.output);
  // Detailed cell lists have their own budget, the worksheet row limit.
  const standalone = limitedFlags(result.flags.filter((flag) => !references(flag)?.length));
  const flags = [...standalone, ...result.flags.filter((flag) => references(flag)?.length)];
  let count = 1 + keys.length + result.removedRows.length;
  const events = flags.map((flag) => {
    const start = count;
    count += references(flag)?.length || 1;
    return { start, flag };
  });
  const firstFormula = count;
  count += formulas.length;
  const firstProtected = count;
  count += protectedList.length;
  const omitted = count > limits.rows ? count - limits.rows + 1 : 0;
  return {
    events,
    omitted,
    length: Math.min(count, limits.rows),
    formulas,
    protectedList,
    firstFormula,
    firstProtected,
  };
}

export function truncatedLog(result: Result, context: ExportContext = {}) {
  return dimensions(result, context).omitted;
}

function warning(flag: Flag, language: Language, offset: number): Entry {
  const label = flags[flag.flag][language];
  if (flag.omitted) {
    const amount = String(flag.omitted);
    const more = language === "fr" ? "et " + amount + " autres" : "and " + amount + " more";
    return [label + ", " + more, flag.omitted];
  }
  if (flag.flag === "outsideDimension") {
    const ranges = [flag.declaredRange, flag.cellsRange].join(" / ");
    return [label + " " + ranges, flag.cellsOutside ?? null];
  }
  const refs = references(flag);
  const ref = refs?.[offset];
  const count = offset === 0 ? (flag.count ?? refs?.length ?? null) : null;
  const column = ref && typeof ref !== "number" && "column" in ref ? ref.column : flag.column;
  const row = typeof ref === "number" ? ref : ref?.sourceRow;
  return [label, count, column, row ?? flag.sourceRow ?? null];
}

function detail(log: ReturnType<typeof dimensions>, language: Language, row: number): Entry {
  const fr = language === "fr";
  const protectedCell = log.protectedList[row - log.firstProtected];
  if (protectedCell) {
    const label = fr ? "Cellule protégée dans le CSV" : "Protected CSV cell";
    return [label, null, protectedCell.column, protectedCell.sourceRow];
  }
  const formula = log.formulas[row - log.firstFormula];
  if (formula) {
    const label = fr ? "Formule sans résultat mémorisé" : "Formula without a cached value";
    return [label, null, formula];
  }
  if (row < log.firstFormula) {
    let lo = 0;
    let hi = log.events.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((log.events[mid]?.start ?? Infinity) > row) hi = mid;
      else lo = mid + 1;
    }
    const event = log.events[lo - 1];
    if (event) return warning(event.flag, language, row - event.start);
  }
  throw new CleanerError("export", ["xlsx", fr ? "Journal!A" : "Log!A"]);
}

export function journal(result: Result, language: Language, context: ExportContext = {}) {
  const log = dimensions(result, context);
  const { omitted, length } = log;
  const fr = language === "fr";
  function entry(row: number): Entry {
    if (!row) {
      return fr
        ? ["Opération", "Nombre", "Colonne", "Ligne source", "Doublon de"]
        : ["Action", "Count", "Column", "Source row", "Duplicate of"];
    }
    if (omitted && row === length - 1) {
      return [String(omitted) + (fr ? " entrées non listées" : " unlisted entries")];
    }
    const key = keys[row - 1];
    if (key) return [counters[key][language], result.counters[key]];
    const removed = result.removedRows[row - keys.length - 1];
    if (removed) {
      const empty = { fr: "Ligne vide", en: "Empty row" };
      const duplicate = { fr: "Doublon", en: "Duplicate" };
      const event = removed.reason === "emptyRow" ? empty : duplicate;
      return [event[language], null, null, removed.sourceRow, removed.duplicateOf ?? null];
    }
    return detail(log, language, row);
  }
  return { length, entry };
}

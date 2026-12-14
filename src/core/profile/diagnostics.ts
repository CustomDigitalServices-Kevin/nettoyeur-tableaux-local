import type { Language } from "../model";

export interface Diagnostics {
  row: string;
  more: (count: number) => string;
  and: string;
  quote: (value: string) => string;
  mixedOrders: (values: string[]) => string;
  invalidDate: string;
  invalidDates: string;
  shortYear: string;
  xlsxOnly: string;
  unsafe: string;
  formulaZero: string;
  ansiNumber: string;
  ansiText: string;
  shifted: (line: string, previous: string, value: string, name: string) => string;
}

export const diagnostics: Record<Language, Diagnostics> = {
  fr: {
    row: "ligne",
    more: (count) => " et " + String(count) + " autres",
    and: " et ",
    quote: (value) => "« " + value + " »",
    mixedOrders: (values) => values.join(" (JJ/MM) et ") + " (MM/JJ) dans la même colonne",
    invalidDate: " n'est pas une date",
    invalidDates: " ne sont pas des dates",
    shortYear: "année sur deux chiffres : jamais convertie",
    xlsxOnly: " [xlsx seulement]",
    unsafe: " dépasse 2^53 : colonne laissée en nombres",
    formulaZero: "formule, format 0 : pas un code",
    ansiNumber:
      "Excel a remplacé U+202F par ? en enregistrant en ANSI : donnée perdue à la source. Conversion tout ou rien par colonne : la colonne reste en texte.",
    ansiText: "Windows-1252 : un « ? » peut remplacer un caractère qu'Excel n'a pas pu enregistrer",
    shifted: (line, previous, value, name) =>
      `Ligne ${line} irrégulière : « ${previous},${value} » sans guillemets a décalé les champs. « ${name} » vaut ${previous} sur cette ligne : à corriger dans la source.`,
  },
  en: {
    row: "row",
    more: (count) => " and " + String(count) + " more",
    and: " and ",
    quote: (value) => '"' + value + '"',
    mixedOrders: (values) => values.join(" (DD/MM) and ") + " (MM/DD) in the same column",
    invalidDate: " is not a date",
    invalidDates: " are not dates",
    shortYear: "two-digit year, never converted",
    xlsxOnly: " [xlsx only]",
    unsafe: " exceeds 2^53. The column remains numeric",
    formulaZero: "formula with format 0, not a code",
    ansiNumber:
      "Excel replaced U+202F with ? when saving in ANSI. The original character was lost. All values must be valid to convert a column, so the column remains text.",
    ansiText: 'Windows-1252: a "?" may stand for a character Excel could not save',
    shifted: (line, previous, value, name) =>
      `Irregular row ${line}. The unquoted value "${previous},${value}" shifted the fields. "${name}" contains ${previous} on this row. Correct it in the source file.`,
  },
};

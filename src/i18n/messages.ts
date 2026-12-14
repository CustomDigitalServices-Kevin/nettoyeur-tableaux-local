import type { Language } from "../core/model";
import { fr } from "./fr";
import { en } from "./en";

export const messages = { fr, en };
export const LOCALE_STORAGE_KEY = "cds.nettoyeur-tableaux.v1.locale";

function supported(value: string | null): value is Language {
  return value === "fr" || value === "en";
}

export function detectLocale(): Language {
  const language = new URLSearchParams(location.search).get("lang");
  if (supported(language)) return language;
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (supported(saved)) return saved;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function persistLocale(language: Language) {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, language);
  } catch {
    // The preference remains in memory.
  }
}

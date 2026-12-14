import { createContext, useContext } from "react";
import type { Language } from "../core/model";
import type { fr } from "./fr";

interface Locale {
  language: Language;
  setLanguage: (language: Language) => void;
  t: typeof fr;
}

export const LocaleContext = createContext<Locale | null>(null);

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("Missing LocaleProvider");
  return value;
}

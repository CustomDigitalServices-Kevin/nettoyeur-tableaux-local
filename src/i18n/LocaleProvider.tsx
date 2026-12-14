import { type ReactNode, useEffect, useState } from "react";
import type { Language } from "../core/model";
import { LocaleContext } from "./context";
import { detectLocale, persistLocale, messages } from "./messages";

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [language, update] = useState(detectLocale);
  const t = messages[language];
  function setLanguage(next: Language) {
    persistLocale(next);
    update(next);
  }
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t.title;
  }, [language, t]);
  return <LocaleContext value={{ language, setLanguage, t }}>{children}</LocaleContext>;
}

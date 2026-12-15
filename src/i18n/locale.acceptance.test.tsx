// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LocaleProvider } from "./LocaleProvider";
import { useLocale } from "./context";
import { detectLocale, LOCALE_STORAGE_KEY, messages } from "./messages";

afterEach(() => {
  cleanup();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

const forbidden = /[\u2013\u2014\u2019\u201c\u201d]/u;

it("uses straight apostrophes, plain English quotes and no long dashes in shipped texts", () => {
  const files = ["README.md", "CHANGELOG.md"];
  for (const dir of ["src/i18n", "docs"]) {
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) files.push(join(file.parentPath, file.name));
    }
  }
  for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(forbidden);
});

it("A-I18N-1 provides complete bilingual labels, warnings and errors", () => {
  expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.fr).sort());
  for (const language of Object.values(messages)) {
    for (const message of Object.values(language)) {
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toMatch(forbidden);
    }
    expect(language.csvWarning).toContain("OWASP");
    expect(language.csvWarning).toContain("+33612345678");
    expect(language.csvWarning).toContain("XLSX");
    expect(language.powerApps).toContain("Ctrl+T");
  }
});

it("N01 describes the simultaneous preview and warning in both README sections", () => {
  const readme = readFileSync("README.md", "utf8");
  expect(readme).toContain("en même temps que le résultat");
  expect(readme).toContain("alongside the result");
});

it("resolves query language before saved language and browser language", () => {
  localStorage.setItem(LOCALE_STORAGE_KEY, "fr");
  history.replaceState(null, "", "/?lang=en");
  expect(detectLocale()).toBe("en");
  history.replaceState(null, "", "/?lang=es");
  expect(detectLocale()).toBe("fr");
  localStorage.setItem(LOCALE_STORAGE_KEY, "invalid");
  expect(detectLocale()).toBe(navigator.language.startsWith("fr") ? "fr" : "en");
});

function LanguageChoice() {
  const { t, setLanguage } = useLocale();
  return (
    <button
      onClick={() => {
        setLanguage("en");
      }}
    >
      {t.error_encrypted}
    </button>
  );
}

it("A-I18N-1 switches worker errors, document title and pronunciation", async () => {
  history.replaceState(null, "", "/?lang=fr");
  render(
    <LocaleProvider>
      <LanguageChoice />
    </LocaleProvider>,
  );
  expect(document.documentElement.lang).toBe("fr");
  const button = screen.getByRole("button", { name: /Classeur protégé/ });
  await userEvent.click(button);
  expect(button.textContent).toContain("Password-protected");
  expect(document.documentElement.lang).toBe("en");
  expect(document.title).toBe(messages.en.title);
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
});

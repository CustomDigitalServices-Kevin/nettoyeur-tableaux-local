import { Component, type ReactNode, useRef, useState } from "react";
import licenses from "../../THIRD-PARTY-LICENSES.txt?raw";
import { useLocale } from "../i18n/context";
import { type Session, useCleaner } from "./useCleaner";
import { Upload } from "../components/Upload";
import { Status } from "../components/Status";
import { Source } from "../components/Source";
import { RulesPanel } from "../components/RulesPanel";
import { Compare } from "../components/Compare";
import { ExportPanel } from "../components/ExportPanel";

function Header({ session }: { session: Session }) {
  const { t, language, setLanguage } = useLocale();
  const { preview, send } = session;
  return (
    <header>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          CDS
        </span>
        <span>Custom Digital Services</span>
      </div>
      <div role="group" aria-label={t.language} className="language">
        {(["fr", "en"] as const).map((lang) => (
          <button
            key={lang}
            data-testid={"lang-" + lang}
            lang={lang}
            aria-label={lang === "fr" ? "FR Français" : "EN English"}
            aria-pressed={lang === language}
            disabled={session.status === "working"}
            onClick={() => {
              if (language === lang) return;
              setLanguage(lang);
              if (preview) send({ type: "clean", settings: preview.settings, language: lang });
            }}
          >
            {lang.toUpperCase()}
          </button>
        ))}
      </div>
    </header>
  );
}

function Footer() {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <footer>
      <p>{t.marks}</p>
      <button className="link" data-testid="licenses" onClick={() => dialog.current?.showModal()}>
        {t.licenses}
      </button>
      <dialog aria-labelledby="licenses" ref={dialog}>
        <button onClick={() => dialog.current?.close()}>{t.close}</button>
        <h2 id="licenses">{t.licenses}</h2>
        <pre lang="en">{licenses}</pre>
      </dialog>
    </footer>
  );
}

type Reset = { reset: () => void };

function Workspace({ reset }: Reset) {
  const session = useCleaner();
  const { t } = useLocale();
  const { preview, status, send } = session;
  const busy = status === "working";
  const source = session.sheets.length > 0 || preview || session.retryText;
  return (
    <>
      <Header session={session} />
      <main>
        <h1>{t.title}</h1>
        <p className="lead">{t.tagline}</p>
        <Status session={session} reset={reset} />
        <fieldset aria-label={t.title} aria-busy={busy} disabled={status !== "ready"}>
          <Upload session={session} />
          {source && <Source session={session} />}
          {preview && (
            <>
              <RulesPanel preview={preview} send={send} />
              <Compare preview={preview} send={send} />
              <ExportPanel preview={preview} send={send} busy={busy} />
            </>
          )}
        </fieldset>
      </main>
    </>
  );
}

function Recovery({ reset }: Reset) {
  const { t } = useLocale();
  return (
    <main>
      <h1>{t.title}</h1>
      <p role="alert">{t.error_internal}</p>
      <button onClick={reset}>{t.restart}</button>
    </main>
  );
}

class Boundary extends Component<Reset & { children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error) {
    console.error(error);
  }

  override render() {
    return this.state.failed ? <Recovery reset={this.props.reset} /> : this.props.children;
  }
}

export function App() {
  const [session, restart] = useState(0);
  function reset() {
    restart((id) => id + 1);
  }
  return (
    <>
      <Boundary key={session} reset={reset}>
        <Workspace reset={reset} />
      </Boundary>
      <Footer />
    </>
  );
}

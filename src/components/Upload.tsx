import { useRef, useState } from "react";
import fr from "../../examples/contacts.csv?raw";
import en from "../../examples/contacts-en.csv?raw";
import { limits } from "../core/limits";
import { useLocale } from "../i18n/context";
import type { Session } from "../ui/useCleaner";

function Illustration() {
  return (
    <svg aria-hidden="true" width="104" height="84" viewBox="0 0 104 84" fill="none">
      <g stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">
        <rect x="11" y="12" rx="6" width="70" height="54" fill="white" />
        <path d="M11 26h70M11 40h70M11 53h55M33 26v40M57 26v40" />
        <rect x="12" y="13" width="68" height="12" rx="4" fill="currentColor" />
        <circle cx="78" cy="58" r="20" fill="#c1f5d9" />
        <path strokeLinecap="round" d="M69 58l6 6 12-13" />
      </g>
    </svg>
  );
}

function Browse({ session, loaded }: { session: Session; loaded: boolean }) {
  const { t } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const disabled = session.status !== "ready";
  return (
    <>
      <input
        type="file"
        ref={input}
        hidden
        disabled={disabled}
        data-testid="file"
        accept=".xlsx,.csv,.txt"
        aria-label={t.browse}
        onChange={(event) => {
          const next = event.target.files?.[0];
          if (next && !disabled) session.open(next);
          event.target.value = "";
        }}
      />
      <button
        className={loaded ? "" : "primary"}
        data-testid="browse"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {loaded ? t.newFile : t.browse}
      </button>
    </>
  );
}

function Example({ session }: { session: Session }) {
  const { t, language } = useLocale();
  function open() {
    session.open(new File([language === "fr" ? fr : en], "contacts.csv"));
  }
  return (
    <>
      <button
        className="link"
        data-testid="example"
        disabled={session.status !== "ready"}
        onClick={open}
      >
        {t.example}
      </button>
      <p className="privacy">{t.intro}</p>
    </>
  );
}

export function Upload({ session }: { session: Session }) {
  const { t } = useLocale();
  const { file, open, status, sheets, preview } = session;
  const [drag, setDrag] = useState(false);
  const loaded = sheets.length > 0 || preview !== undefined;
  const disabled = status !== "ready";
  return (
    <section
      className={"upload" + (loaded ? " compact" : "") + (drag ? " drag" : "")}
      onDragOver={(event) => {
        event.preventDefault();
        setDrag(!disabled);
      }}
      onDragLeave={() => {
        setDrag(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDrag(false);
        const next = event.dataTransfer.files[0];
        if (next && !disabled) open(next);
      }}
    >
      {!loaded && <Illustration />}
      <div>
        <h2>
          <span className="step">1</span>
          {loaded ? file?.name : t.drop}
        </h2>
        {!loaded && (
          <p>
            XLSX · CSV · TXT · {limits.size / 1048576} {t.sizeLabel}
          </p>
        )}
      </div>
      <Browse session={session} loaded={loaded} />
      {!loaded && <Example session={session} />}
    </section>
  );
}

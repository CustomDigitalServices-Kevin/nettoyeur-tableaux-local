import { useState } from "react";
import type { Culture, Encoding } from "../core/model";
import { useLocale } from "../i18n/context";
import type { Session } from "../ui/useCleaner";
import { Delimiter, RawRows, type Panel } from "./Fields";

function HeaderLine({ preview, send }: Panel) {
  const { t } = useLocale();
  const { settings, firstRow, sourceRows } = preview;
  const [draft, setDraft] = useState<string>();
  const current = String(settings.headerRow ?? firstRow);
  function update(headerRow: number | null) {
    send({ type: "clean", settings: { ...settings, headerRow, choices: {} } });
  }
  return (
    <>
      <label>
        {t.header}
        <input
          type="number"
          min={firstRow}
          max={firstRow + sourceRows - 1}
          required
          data-testid="header"
          value={draft ?? current}
          disabled={settings.headerRow === null}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onBlur={({ currentTarget }) => {
            const row = currentTarget.valueAsNumber;
            setDraft(undefined);
            if (currentTarget.validity.valid && row !== settings.headerRow) update(row);
          }}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          data-testid="no-header"
          checked={settings.headerRow === null}
          onChange={(event) => {
            update(event.target.checked ? null : firstRow);
          }}
        />
        {t.noHeader}
      </label>
    </>
  );
}

function EncodingChoice({ session }: { session: Session }) {
  const { language, t } = useLocale();
  const { file, send, preview } = session;
  const options = preview?.options ?? session.options;
  return (
    <label>
      {t.encodingLabel}
      <select
        value={options?.encoding ?? ""}
        data-testid="encoding"
        onChange={(event) => {
          const encoding = event.target.value as Encoding;
          if (file) send({ type: "open", file, options: { ...options, encoding }, language });
        }}
      >
        {!options?.encoding && (
          <option value="" disabled>
            {t.chooseEncoding}
          </option>
        )}
        {["utf-8", "utf-16le", "utf-16be", "windows-1252"].map((item) => (
          <option value={item} key={item}>
            {item.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}

function FormatFields({ preview, send }: Panel) {
  const { t } = useLocale();
  const { settings } = preview;
  return (
    <>
      <HeaderLine key={settings.headerRow ?? "none"} preview={preview} send={send} />
      <label>
        {t.locale}
        <select
          value={settings.dataLocale}
          data-testid="data-locale"
          onChange={(event) => {
            const dataLocale = event.target.value as Culture;
            send({ type: "clean", settings: { ...settings, dataLocale } });
          }}
        >
          <option value="fr-FR">{t.france}</option>
          <option value="en-US">{t.usa}</option>
        </select>
      </label>
    </>
  );
}

function SheetChoice({ session }: { session: Session }) {
  const { language, t } = useLocale();
  const { preview, send, sheets } = session;
  return (
    <label>
      {t.sheet}
      <select
        data-testid="sheet"
        value={preview?.sheet ?? ""}
        onChange={(event) => {
          send({ type: "select", language, sheet: event.target.value });
        }}
      >
        <option disabled value="">
          {t.choose}
        </option>
        {sheets.map((sheet) => (
          // An explicit value keeps the exact name: the text fallback collapses spaces.
          <option key={sheet} value={sheet}>
            {sheet}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextFields({ session }: { session: Session }) {
  const { language, t } = useLocale();
  const { preview, file, send } = session;
  const options = preview?.options ?? session.options;
  return (
    <>
      <Delimiter
        id="separator"
        value={options?.separator ?? ""}
        change={(separator) => {
          if (file) send({ type: "open", file, options: { ...options, separator }, language });
        }}
      />
      <EncodingChoice session={session} />
      {session.retryText && <p>{t.retryText}</p>}
    </>
  );
}

export function Source({ session }: { session: Session }) {
  const { t } = useLocale();
  const { preview, send, sheets } = session;
  return (
    <section>
      <h2>
        <span className="step">2</span>
        {t.source}
      </h2>
      <div className="fields">
        {sheets.length > 0 && <SheetChoice session={session} />}
        {preview && <FormatFields preview={preview} send={send} />}
        {(preview?.options.encoding || session.retryText) && <TextFields session={session} />}
      </div>
      {preview && (
        <>
          <p>{t.localeHint}</p>
          {(preview.fallback || preview.invalidLine !== undefined) && (
            <p className="warning">
              {t.fallback}
              {preview.invalidLine !== undefined && ` ${t.fileLine} ${String(preview.invalidLine)}`}
            </p>
          )}
          <RawRows
            rows={preview.headerPreview}
            csv={preview.sheet === null}
            title={t.raw}
            highlight={preview.settings.headerRow}
          />
        </>
      )}
    </section>
  );
}

import { useState } from "react";
import type { Separator } from "../core/model";
import { useLocale } from "../i18n/context";
import type { ExportOptions, Format } from "../workers/protocol";
import { Delimiter, type Panel } from "./Fields";
import { AlertList } from "./Flags";

interface ConfirmProps {
  preview: Panel["preview"];
  confirmed: boolean;
  change: (value: boolean) => void;
}

function Confirm({ preview, confirmed, change }: ConfirmProps) {
  const { t } = useLocale();
  const { missingFormulas, omittedFormulas = 0 } = preview;
  return (
    <div className="warning">
      <strong>{t.missing}</strong> {missingFormulas.join(", ")}
      {omittedFormulas > 0 && " " + t.more.replace("{n}", String(omittedFormulas))}
      <label className="check">
        <input
          type="checkbox"
          checked={confirmed}
          data-testid="formula-confirm"
          onChange={(event) => {
            change(event.target.checked);
          }}
        />
        {t.confirmMissing}
      </label>
    </div>
  );
}

function ProtectedList({ preview }: Pick<Panel, "preview">) {
  const { t } = useLocale();
  const { protectedCells = [], prefixes, sheet } = preview;
  const label = sheet === null ? t.record : t.sourceRow;
  const omitted = prefixes - protectedCells.length;
  if (!protectedCells.length) return null;
  return (
    <details data-testid="protected-cells">
      <summary>{t.protectedCells}</summary>
      <ul className="alerts">
        {protectedCells.map(({ column, sourceRow }, i) => (
          <li key={i}>
            {column} · {sourceRow === null ? t.header : label} {sourceRow}
          </li>
        ))}
        {omitted > 0 && <li>{t.more.replace("{n}", String(omitted))}</li>}
      </ul>
    </details>
  );
}

interface CsvProps {
  preview: Panel["preview"];
  protect: boolean;
  separator: Separator;
  guard: (enabled: boolean) => void;
  choose: (value: Separator) => void;
}

function CsvOptions({ preview, protect, separator, guard, choose }: CsvProps) {
  const { t } = useLocale();
  return (
    <>
      <h3>CSV</h3>
      <p>{t.csvWarning}</p>
      <Delimiter id="csv-separator" value={separator} change={choose} />
      <label className="check">
        <input
          type="checkbox"
          checked={protect}
          data-testid="protect"
          onChange={(event) => {
            guard(event.target.checked);
          }}
        />
        {t.protect}
      </label>
      <p aria-live="polite">
        {protect ? (
          String(preview.prefixes) + " " + t.prefix
        ) : (
          <strong className="warning">{t.unprotected}</strong>
        )}
      </p>
      {protect && <ProtectedList preview={preview} />}
    </>
  );
}

interface LogProps {
  truncated: number;
  log: boolean;
  include: (enabled: boolean) => void;
}

function LogOptions({ truncated, log, include }: LogProps) {
  const { t } = useLocale();
  return (
    <>
      <h3>XLSX</h3>
      <p>{t.powerApps}</p>
      <label className="check">
        <input
          type="checkbox"
          checked={log}
          data-testid="log"
          onChange={(event) => {
            include(event.target.checked);
          }}
        />
        {t.journal}
      </label>
      {log && truncated > 0 && (
        <p className="warning">
          {truncated} {t.truncated}
        </p>
      )}
    </>
  );
}

type Exports = Panel & { busy: boolean };

function ScriptInfo({ preview }: Pick<Panel, "preview">) {
  const { t } = useLocale();
  const overrides = preview.flags.filter((flag) => flag.flag === "mNotEquivalent");
  if (preview.settings.headerRow === null) return <p className="warning">{t.error_noHeader}</p>;
  return (
    <>
      <p>{t.script}</p>
      {overrides.length > 0 && (
        <div className="warning">
          <AlertList flags={overrides} />
        </div>
      )}
    </>
  );
}

function Actions({ preview, send, busy, confirmed }: Exports & { confirmed: boolean }) {
  const { language, t } = useLocale();
  const [log, include] = useState(true);
  const [protect, guard] = useState(true);
  const initial = preview.settings.dataLocale === "fr-FR" ? ";" : ",";
  const [separator, choose] = useState<Separator>(initial);
  const truncated = protect
    ? preview.truncatedLog
    : (preview.truncatedLogWithoutProtection ?? preview.truncatedLog);
  const options: ExportOptions = { language, log, protect, separator, confirmed };
  function button(format: Format) {
    const needsHeader = format === "m" && preview.settings.headerRow === null;
    return (
      <button
        className={format === "xlsx" ? "primary" : ""}
        data-testid={"export-" + format}
        disabled={busy || needsHeader || (!confirmed && preview.missingFormulas.length > 0)}
        onClick={() => {
          send({ type: "export", options, format });
        }}
      >
        {t.download} {format === "m" ? "Power Query M" : format.toUpperCase()}
      </button>
    );
  }
  const csv = { preview, protect, separator, guard, choose };
  return (
    <div className="downloads">
      <div>
        <LogOptions truncated={truncated} log={log} include={include} />
        {button("xlsx")}
      </div>
      <div>
        <CsvOptions {...csv} />
        {button("csv")}
      </div>
      <div>
        <h3>Power Query M</h3>
        <ScriptInfo preview={preview} />
        {button("m")}
      </div>
    </div>
  );
}

export function ExportPanel(props: Exports) {
  const { t } = useLocale();
  const [confirmed, change] = useState(false);
  const { preview } = props;
  return (
    <section>
      <h2>
        <span className="step">5</span>
        {t.exportTitle}
      </h2>
      <p>{t.warning}</p>
      {preview.missingFormulas.length > 0 && (
        <Confirm preview={preview} confirmed={confirmed} change={change} />
      )}
      <Actions key={preview.settings.dataLocale} {...props} confirmed={confirmed} />
    </section>
  );
}

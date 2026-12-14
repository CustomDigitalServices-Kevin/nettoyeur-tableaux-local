import type { Flag } from "../core/model";
import { useLocale } from "../i18n/context";
import { RawRows, type Panel } from "./Fields";

type Location = NonNullable<Flag["cells"]>[number];

function location(cell: Location) {
  if (typeof cell === "number") return String(cell);
  const label = "column" in cell ? cell.column : cell.value;
  return String(cell.sourceRow) + " (" + label + ")";
}

function RangeWarning({ item }: { item: Flag }) {
  const { t } = useLocale();
  return (
    <div className="warning">
      {t.declaredRange} {item.declaredRange} · {t.cellsRange} {item.cellsRange} · {t.cellsOutside}{" "}
      {item.cellsOutside}. {t.saveAgain}
    </div>
  );
}

function Alert({ item, csv }: { item: Flag; csv: boolean }) {
  const { t } = useLocale();
  const label = csv ? t.record : t.sourceRow;
  const references = item.cells ?? item.failing;
  if (item.omitted !== undefined) {
    return (
      <li>
        {t[item.flag]} · {t.more.replace("{n}", String(item.omitted))}
      </li>
    );
  }
  return (
    <li>
      {item.column && <strong>{item.column} · </strong>}
      {item.sourceRow && (
        <strong>
          {label} {item.sourceRow} ·{" "}
        </strong>
      )}
      {t[item.flag]}
      {item.flag === "outsideDimension" && <RangeWarning item={item} />}
      {item.reason && <> · {t[item.reason]}</>}
      {item.note && <> · {item.note}</>}
      {item.proposedOrder && (
        <>
          {" "}
          · {t.suggested} {t[item.proposedOrder]}
        </>
      )}
      {item.fields !== undefined && (
        <>
          {" "}
          · {item.fields} {t.fields} ({item.expectedFields} {t.expected})
        </>
      )}
      {item.numbers !== undefined && (
        <>
          {" "}
          · {t.number} {item.numbers} · {t.text} {item.texts}
        </>
      )}
      {references && " · " + label + " " + references.map(location).join(", ")}
      {item.omittedReferences !== undefined &&
        " " + t.more.replace("{n}", String(item.omittedReferences))}
    </li>
  );
}

export function AlertList({ flags, csv = false }: { flags: Flag[]; csv?: boolean }) {
  return (
    <ul className="alerts">
      {flags.map((item, index) => (
        <Alert key={index} item={item} csv={csv} />
      ))}
    </ul>
  );
}

export function Flags({ preview, send }: Panel) {
  const { t } = useLocale();
  const { flags, settings, irregularRows } = preview;
  const confirmed = settings.choices.irregularRowsConfirmed ?? false;
  const irregular = flags.some((item) => item.flag === "irregularRow");
  if (flags.length === 0) return null;
  const count = flags.reduce((total, item) => total + (item.omitted ?? 1), 0);
  return (
    <div className="review" data-testid="flags">
      <h3>
        {t.alerts} ({count})
      </h3>
      <AlertList flags={flags} csv={preview.sheet === null} />
      {irregular && (
        <>
          <RawRows rows={irregularRows} title={t.irregularRow} csv />
          {!confirmed && <p>{t.suspended}</p>}
          <label className="check">
            <input
              type="checkbox"
              data-testid="irregular-confirm"
              checked={confirmed}
              onChange={() => {
                const choices = { ...settings.choices, irregularRowsConfirmed: !confirmed };
                send({ type: "clean", settings: { ...settings, choices } });
              }}
            />
            {t.confirm}
          </label>
        </>
      )}
    </div>
  );
}

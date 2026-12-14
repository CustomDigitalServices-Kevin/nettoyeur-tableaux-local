import type { Order, Profile, Rules } from "../core/model";
import { useLocale } from "../i18n/context";
import type { Panel } from "./Fields";
import { Flags } from "./Flags";

function Toggles({ preview, send }: Panel) {
  const { t } = useLocale();
  const { settings } = preview;
  const keys = Object.keys(settings.rules) as (keyof Rules)[];
  return (
    <div className="toggles">
      {keys.map((key) => (
        <label className="check" key={key}>
          <input
            type="checkbox"
            data-testid={"rule-" + key}
            checked={settings.rules[key]}
            onChange={(event) => {
              const rules = { ...settings.rules, [key]: event.target.checked };
              const choices = key === "harmonizeHeaders" ? {} : settings.choices;
              send({ type: "clean", settings: { ...settings, rules, choices } });
            }}
          />
          {t[key]}
        </label>
      ))}
    </div>
  );
}

type ColumnProps = Panel & { name: string };

function TypeLock({ name, preview, send }: ColumnProps) {
  const { t } = useLocale();
  const { settings } = preview;
  const { choices } = settings;
  const locks = new Map(Object.entries(choices.locks ?? {}));
  const value = locks.get(name) ?? "";
  function change(next: string) {
    if (next === "text" || next === "number" || next === "date" || next === "keep") {
      locks.set(name, next);
    } else {
      locks.delete(name);
    }
    const updated = Object.fromEntries(locks);
    send({ type: "clean", settings: { ...settings, choices: { ...choices, locks: updated } } });
  }
  return (
    <select
      value={value}
      data-testid={"lock-" + name}
      aria-label={t.lock + " " + name}
      onChange={(event) => {
        change(event.target.value);
      }}
    >
      <option value="">{t.automatic}</option>
      {(["keep", "text", "number", "date"] as const).map((type) => (
        <option key={type} value={type}>
          {t[type]}
        </option>
      ))}
    </select>
  );
}

function DateOrder({ name, preview, send, info }: ColumnProps & { info: Profile }) {
  const { t } = useLocale();
  const { settings } = preview;
  const dateOrder = new Map<string, Order>(Object.entries(settings.choices.dateOrder ?? {}));
  const value = dateOrder.get(name) ?? "";
  function change(next: string) {
    if (next === "DMY" || next === "MDY" || next === "YMD") dateOrder.set(name, next);
    else dateOrder.delete(name);
    const choices = { ...settings.choices, dateOrder: Object.fromEntries(dateOrder) };
    send({ type: "clean", settings: { ...settings, choices } });
  }
  return (
    <>
      <select
        value={value}
        data-testid={"order-" + name}
        aria-label={t.order + " " + name}
        onChange={(event) => {
          change(event.target.value);
        }}
      >
        <option value="">{info.needsChoice ? t.keep : t.automatic}</option>
        {(["DMY", "MDY", "YMD"] as const).map((order) => (
          <option key={order} value={order}>
            {t[order]}
          </option>
        ))}
      </select>
      {info.proposedOrder && (
        <small>
          {t.suggested} {t[info.proposedOrder]}
        </small>
      )}
    </>
  );
}

function ProfileRow(props: ColumnProps) {
  const { t } = useLocale();
  const { name, preview } = props;
  const info = preview.profile[name];
  if (!info) return null;
  const date =
    info.kind === "dateText" ||
    info.kind === "incoherent" ||
    preview.settings.choices.locks?.[name] === "date";
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {t[info.kind]}
        {info.kind === "dateText" && (
          <small>
            {t.DMY} {info.dmyOnly} · {t.MDY} {info.mdyOnly} · {info.ambiguous} {t.ambiguous} ·{" "}
            {info.sameInBothOrders} {t.same}
          </small>
        )}
        {info.reason && <small>{info.reason}</small>}
        {info.note && <small>{info.note}</small>}
      </td>
      <td>
        <TypeLock {...props} />
      </td>
      <td>{date && <DateOrder {...props} info={info} />}</td>
    </tr>
  );
}

export function RulesPanel(props: Panel) {
  const { t } = useLocale();
  return (
    <section>
      <h2>
        <span className="step">3</span>
        {t.rules}
      </h2>
      <Toggles {...props} />
      <Flags {...props} />
      <p>{t.hint}</p>
      <div className="scroll" role="region" tabIndex={0} aria-label={t.profile}>
        <table>
          <caption>
            {t.profile} · {props.preview.profileRows} {t.rows}
          </caption>
          <thead>
            <tr>
              {[t.column, t.profile, t.lock, t.order].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.preview.decisions.ColumnNames.map((name) => (
              <ProfileRow key={name} name={name} {...props} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

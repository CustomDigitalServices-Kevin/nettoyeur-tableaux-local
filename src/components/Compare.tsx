import { useState } from "react";
import type { Counters } from "../core/model";
import { useLocale } from "../i18n/context";
import { display } from "../ui/display";
import { pageSize, type Preview } from "../workers/protocol";
import type { Panel } from "./Fields";

function Comparison({ preview, before }: { preview: Preview; before: boolean }) {
  const { t } = useLocale();
  const { columns, page, settings, decisions } = preview;
  const positions = new Map(decisions.ColumnNames.map((name, i) => [name, i]));
  const title = before ? t.before : t.after;
  return (
    <div className="scroll" role="region" aria-label={title} tabIndex={0}>
      <table>
        <caption>
          {title} · <mark>{t.changed}</mark>
        </caption>
        <thead>
          <tr>
            <th scope="col">{preview.sheet === null ? t.record : t.sourceRow}</th>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {page.after.map((row, i) => (
            <tr key={row.sourceRow}>
              <th scope="row">{row.sourceRow}</th>
              {row.cells.map((cell, j) => {
                const pos = positions.get(columns[j] ?? "") ?? j;
                const source = page.before[i]?.cells[pos];
                const changed = source?.v !== cell?.v || source?.t !== cell?.t;
                return (
                  <td key={j} className={changed ? "changed" : ""}>
                    {changed && <span className="sr">{t.changed} </span>}
                    {display(before ? source : cell, settings.dataLocale)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Summary({ counters }: { counters: Counters }) {
  const { t } = useLocale();
  const keys = Object.keys(counters) as (keyof Counters)[];
  return (
    <dl className="summary">
      {keys.map((key) => (
        <div key={key}>
          <dt>{t[key]}</dt>
          <dd>{counters[key]}</dd>
        </div>
      ))}
    </dl>
  );
}

function Pager({ preview, send }: Panel) {
  const { t } = useLocale();
  const { total, page } = preview;
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button
        disabled={page.index === 0}
        onClick={() => {
          send({ type: "page", index: page.index - 1 });
        }}
      >
        {t.prev}
      </button>
      <span aria-live="polite">
        {t.page} {page.index + 1} / {pages}
      </span>
      <button
        disabled={page.index + 1 >= pages}
        onClick={() => {
          send({ type: "page", index: page.index + 1 });
        }}
      >
        {t.next}
      </button>
    </div>
  );
}

export function Compare({ preview, send }: Panel) {
  const { t } = useLocale();
  const [before, toggle] = useState(false);
  const { total, columns, counters } = preview;
  return (
    <section data-testid="preview">
      <h2>
        <span className="step">4</span>
        {t.preview}
      </h2>
      <p aria-live="polite">
        {total} {t.rows} · {columns.length} {t.columns}
      </p>
      <Summary counters={counters} />
      <div className="toolbar">
        <div role="group" aria-label={t.preview}>
          <button
            aria-pressed={before}
            onClick={() => {
              toggle(true);
            }}
          >
            {t.before}
          </button>
          <button
            aria-pressed={!before}
            onClick={() => {
              toggle(false);
            }}
          >
            {t.after}
          </button>
        </div>
        <Pager preview={preview} send={send} />
      </div>
      <Comparison preview={preview} before={before} />
    </section>
  );
}

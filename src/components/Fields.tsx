import type { Row, Separator } from "../core/model";
import type { Preview, Request } from "../workers/protocol";
import { useLocale } from "../i18n/context";

export interface Panel {
  preview: Preview;
  send: (request: Request) => void;
}

interface DelimiterProps {
  id: string;
  value: Separator | "";
  change: (separator: Separator) => void;
}

export function Delimiter({ id, value, change }: DelimiterProps) {
  const { t } = useLocale();
  return (
    <label>
      {t.separator}
      <select
        value={value}
        data-testid={id}
        onChange={(event) => {
          change(event.target.value as Separator);
        }}
      >
        {!value && (
          <option value="" disabled>
            {t.automatic}
          </option>
        )}
        <option value=";">;</option>
        <option value=",">,</option>
        <option value={"\t"}>{t.tab}</option>
        <option value="|">{t.pipe} |</option>
      </select>
    </label>
  );
}

interface RawRowsProps {
  rows: Row[];
  title: string;
  csv?: boolean;
  highlight?: number | null;
}

export function RawRows({ rows, title, highlight, csv }: RawRowsProps) {
  const { t } = useLocale();
  return (
    <div className="scroll" role="region" tabIndex={0} aria-label={title}>
      <table>
        <caption>{title}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.sourceRow} className={row.sourceRow === highlight ? "selected" : ""}>
              <th scope="row">
                <span className="sr">{csv ? t.record : t.sourceRow} </span>
                {row.sourceRow}
              </th>
              {row.cells.map((cell, index) => (
                <td key={index}>{String(cell?.v ?? "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

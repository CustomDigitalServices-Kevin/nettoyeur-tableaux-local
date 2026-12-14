import { useEffect, useRef } from "react";
import { limits } from "../core/limits";
import { useLocale } from "../i18n/context";
import type { Session } from "../ui/useCleaner";

type Failure = NonNullable<Session["error"]>;

function FileDetails({ details }: { details: string[] }) {
  const { t } = useLocale();
  const [first, second, kind] = details;
  if (!first || second === undefined) return null;
  if (kind === "xlsx") {
    const problem =
      second === "sheet"
        ? t.missingSheet
        : second === "relation"
          ? t.missingRelation
          : t.valueCounts + " " + second;
    return (
      <>
        {t.sheet} {first} · {problem}
      </>
    );
  }
  return (
    <>
      {t.fileLine} {first} ·{" "}
      {kind === "nul" ? t.nullPosition.replace("{n}", second) : <code>{second}</code>}
    </>
  );
}

function Details({ code, details }: Failure) {
  const { t, language } = useLocale();
  const [first] = details;
  if (code === "corrupt") return <FileDetails details={details} />;
  if (code === "encoding") return first && first.toUpperCase();
  if (code === "dimensions") {
    return (
      <>
        {details.join(" × ")} · {t.maximum} {limits.columns} × {limits.rows}
      </>
    );
  }
  if (code === "size" || code === "expanded" || code === "ratio" || code === "cells") {
    function amount(value: number) {
      if (code === "size" || code === "expanded") {
        const mb = (value / 1_000_000).toLocaleString(language, { maximumFractionDigits: 6 });
        return mb + " " + t.megabytes;
      }
      return String(value);
    }
    return (
      <>
        {first && amount(Number(first))} · {t.maximum} {amount(limits[code])}
      </>
    );
  }
  return details.join(", ");
}

export function Status({ session, reset }: { session: Session; reset: () => void }) {
  const { t } = useLocale();
  const { status, error } = session;
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alert.current?.focus();
  }, [error]);
  return (
    <>
      <div className={"status " + status}>
        <span role="status" data-testid={status}>
          {status !== "failed" && t[status]}
        </span>
        {status === "working" && (
          <button data-testid="cancel" onClick={reset}>
            {t.cancel}
          </button>
        )}
        {status === "failed" && <button onClick={reset}>{t.restart}</button>}
      </div>
      {error && (
        <div role="alert" ref={alert} tabIndex={-1} data-testid="error" className="warning">
          {t[`error_${error.code}`]} <Details {...error} />
        </div>
      )}
    </>
  );
}

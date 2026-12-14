export function isTimeFormat(format: string) {
  return /[hs]|\[m+\]/i.test(format);
}

export function formatTime(value: number, format: string) {
  const seconds = /s/i.test(format);
  const total = Math.round(Math.abs(value) * (seconds ? 86400 : 1440)) * (seconds ? 1 : 60);
  const hours = Math.floor(total / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hh = /\[h+\]/i.test(format) ? hours : hours % 24;
  const mm = /\[m+\]/i.test(format) ? Math.floor(total / 60) : Math.floor(total / 60) % 60;
  const ss = /\[s+\]/i.test(format) ? total : total % 60;
  return (
    (value < 0 ? "-" : "") +
    [/[h]/i.test(format) && pad(hh), /m/i.test(format) && pad(mm), seconds && pad(ss)]
      .filter(Boolean)
      .join(":")
  );
}

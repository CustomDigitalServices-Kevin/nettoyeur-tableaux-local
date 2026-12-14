import type { Flag, FlagName } from "./model";

export function limitedFlags(flags: Flag[]): Flag[] {
  const count = new Map<FlagName, number>();
  const result: Flag[] = [];
  for (const item of flags) {
    const n = (count.get(item.flag) ?? 0) + 1;
    count.set(item.flag, n);
    if (n <= 100) result.push(item);
  }
  for (const [flag, n] of count) {
    if (n > 100) result.push({ flag, column: null, omitted: n - 100 });
  }
  return result;
}

export function previewFlags(flags: Flag[]): Flag[] {
  return limitedFlags(flags).map((item) => {
    const total = item.cells?.length ?? item.failing?.length ?? 0;
    if (total <= 100) return item;
    const brief = { ...item, omittedReferences: total - 100 };
    if (item.cells) brief.cells = item.cells.slice(0, 100);
    if (item.failing) brief.failing = item.failing.slice(0, 100);
    return brief;
  });
}

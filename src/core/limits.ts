// Measured on 2026-12-14 in Chromium: 2,000,000 cells (22.8 MB XLSX, 87.7 MB expanded)
// preview in 11.6 s and export in 2.5 s, so the cell budget stays at 2 million.
export const limits = {
  size: 32 * 1024 * 1024,
  cells: 2_000_000,
  expanded: 160 * 1024 * 1024,
  ratio: 200,
  rows: 1_048_576,
  columns: 16_384,
  characters: 32_767,
} as const;

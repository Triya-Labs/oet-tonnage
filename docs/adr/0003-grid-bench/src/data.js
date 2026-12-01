// 300 nozzle-like rows × 12 columns: the size of the PRD's bulk-entry target (PRD §3).
export const COLS = ['mark', 'qty', 'nps', 'cls', 'type', 'sch', 'proj', 'elev', 'orient', 'pad', 'spec', 'kg'];
export const ROWS = 300;
export function makeRows(seed) {
  return Array.from({ length: ROWS }, (_, i) =>
    Object.fromEntries(COLS.map((c, j) => [c, `${c}-${i}-${(j * 7 + seed) % 97}`])),
  );
}
export function settle() {
  // Forces style + layout so a measurement includes the browser work, not only the framework's.
  return document.body.offsetHeight;
}

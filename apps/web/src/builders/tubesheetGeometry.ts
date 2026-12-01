// Pure helpers of the tubesheet preview (ADR-0058): SVG path data and plate positions from the kernel's layout.

/** Above this many holes the preview is not drawn (the path would be megabytes). */
export const MAX_PREVIEW_HOLES = 12_000;

export const n = (v: number) => Math.round(v * 100) / 100;

/** One path of circles of radius `r` at the given centres: `M x-r y a r r 0 1 0 2r 0 a r r 0 1 0 -2r 0`. */
export function holesPath(holes: readonly { x: number; y: number }[], r: number): string {
  const d = n(2 * r);
  return holes
    .map((h) => `M${n(h.x - r)} ${n(h.y)}a${n(r)} ${n(r)} 0 1 0 ${d} 0a${n(r)} ${n(r)} 0 1 0 ${-d} 0`)
    .join('');
}

/** y of the impingement plate's top edge: its top corners sit on the OTL circle (KERNEL §6.2). */
export function impingementTop(otlMm: number, widthMm: number): number | null {
  const r = otlMm / 2;
  const half = widthMm / 2;
  return half < r ? Math.sqrt(r * r - half * half) : null;
}

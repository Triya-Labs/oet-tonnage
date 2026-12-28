// Drawing geometry of the custom part sheet: the pieces beside one another, on one base line and to one scale. Lengths
// come in as mm with y up and go out as pixels with y down. No weight is worked out here.

export type Shape =
  | { type: 'rect'; x: number; y: number; w: number; h: number }
  | { type: 'circle'; cx: number; cy: number; r: number }
  | { type: 'poly'; points: [number, number][]; closed: boolean };

export interface Glyph {
  /** Derived primitive id (`preview:web`), and its local id for the label. */
  id: string;
  label: string;
  qty: number;
  /** A hole or cut-out (negative qty). */
  negative: boolean;
  /** Shapes in mm, y up. Empty for rate kinds (drawn as a token) and for primitives that cannot be drawn. */
  shapes: Shape[];
  /** False for rate kinds (fixed, area, volume) and primitives whose numbers are missing. */
  toScale: boolean;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOf(shapes: readonly Shape[]): Box | undefined {
  let b: Box | undefined;
  const add = (x: number, y: number) => {
    if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      b.minX = Math.min(b.minX, x);
      b.minY = Math.min(b.minY, y);
      b.maxX = Math.max(b.maxX, x);
      b.maxY = Math.max(b.maxY, y);
    }
  };
  for (const s of shapes) {
    if (s.type === 'rect') {
      add(s.x, s.y);
      add(s.x + s.w, s.y + s.h);
    } else if (s.type === 'circle') {
      add(s.cx - s.r, s.cy - s.r);
      add(s.cx + s.r, s.cy + s.r);
    } else for (const [x, y] of s.points) add(x, y);
  }
  return b;
}

/** A glyph placed on the canvas: shapes in px (y down), its label position and box. */
export interface PlacedGlyph {
  glyph: Glyph;
  shapes: Shape[];
  /** Label anchor (centre of the slot, under the drawing), px. */
  labelX: number;
  labelY: number;
  /** Slot box, px (hover target). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PreviewLayout {
  placed: PlacedGlyph[];
  /** px per mm; 0 when nothing is drawn to scale. */
  scale: number;
  /** A round length (mm) and its px length for the scale bar; undefined when nothing is to scale. */
  scaleBar?: { mm: number; px: number };
}

export interface LayoutOptions {
  width: number;
  height: number;
  /** Margin around the drawing, px. */
  pad?: number;
  /** Room under each drawing for its label, px. */
  labelHeight?: number;
  /** Room kept above the drawings (for the scale bar), px. */
  top?: number;
  /** Side of a rate token (fixed/area/volume, or a primitive not drawable), px. */
  tokenSize?: number;
}

/** 1, 2, 5 × 10ⁿ not above `x`. */
export function niceLength(x: number): number {
  if (!(x > 0)) return 0;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / e;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * e;
}

/**
 * Lay the glyphs out left to right at one common scale that fits `width × height`: to-scale drawings first (gap
 * 8 % of the largest drawing), then tokens of a fixed size. Shapes come back in px with y pointing down.
 */
export function layoutPreview(glyphs: readonly Glyph[], o: LayoutOptions): PreviewLayout {
  const pad = o.pad ?? 16;
  const labelH = o.labelHeight ?? 18;
  const token = o.tokenSize ?? 36;
  const drawn = glyphs.filter((g) => g.toScale);
  const tokens = glyphs.filter((g) => !g.toScale);
  const boxes = drawn.map((g) => boxOf(g.shapes)!);
  const sizes = boxes.map((b) => ({ w: Math.max(b.maxX - b.minX, 0), h: Math.max(b.maxY - b.minY, 0) }));
  const biggest = Math.max(1, ...sizes.map((s) => Math.max(s.w, s.h)));
  const gapMm = 0.08 * biggest;
  const totalMm =
    sizes.reduce((a, s) => a + Math.max(s.w, biggest * 0.02), 0) + gapMm * Math.max(0, drawn.length - 1);
  const tallMm = Math.max(biggest * 0.02, ...sizes.map((s) => s.h));
  const tokensPx = tokens.length ? tokens.length * (token + 12) : 0;
  const availW = Math.max(10, o.width - 2 * pad - tokensPx);
  const top = o.top ?? 0;
  const availH = Math.max(10, o.height - 2 * pad - labelH - top);
  const scale = drawn.length
    ? Math.min(availW / Math.max(totalMm, 1e-9), availH / Math.max(tallMm, 1e-9))
    : 0;

  const placed: PlacedGlyph[] = [];
  const baseY = pad + top + availH; // drawings sit on one baseline
  let cursor = pad;
  drawn.forEach((g, i) => {
    const b = boxes[i]!;
    const wMm = Math.max(sizes[i]!.w, biggest * 0.02);
    const dx = cursor + ((wMm - sizes[i]!.w) / 2) * scale - b.minX * scale;
    const tx = (x: number) => dx + x * scale;
    const ty = (y: number) => baseY - (y - b.minY) * scale;
    const shapes: Shape[] = g.shapes.map((s) => {
      if (s.type === 'rect')
        return { type: 'rect', x: tx(s.x), y: ty(s.y + s.h), w: s.w * scale, h: s.h * scale };
      if (s.type === 'circle') return { type: 'circle', cx: tx(s.cx), cy: ty(s.cy), r: s.r * scale };
      return { type: 'poly', closed: s.closed, points: s.points.map(([x, y]) => [tx(x), ty(y)]) };
    });
    const w = wMm * scale;
    const h = sizes[i]!.h * scale;
    placed.push({
      glyph: g,
      shapes,
      labelX: cursor + w / 2,
      labelY: baseY + labelH - 4,
      x: cursor,
      y: baseY - h,
      w,
      h,
    });
    cursor += w + gapMm * scale;
  });
  let tx = Math.max(cursor, pad) + (drawn.length ? 12 : 0);
  for (const g of tokens) {
    placed.push({
      glyph: g,
      shapes: [{ type: 'rect', x: tx, y: baseY - token, w: token, h: token }],
      labelX: tx + token / 2,
      labelY: baseY + labelH - 4,
      x: tx,
      y: baseY - token,
      w: token,
      h: token,
    });
    tx += token + 12;
  }
  const out: PreviewLayout = { placed, scale };
  if (scale > 0) {
    const mm = niceLength((o.width * 0.25) / scale);
    out.scaleBar = { mm, px: mm * scale };
  }
  return out;
}

// Live schematic preview of a part (PRD §12.6, ADR-0050): each expanded primitive drawn to one common scale, in
// elevation (side) or plan (top), side by side. Parts carry no placement, so this is a parts sheet, not an
// assembly. Pure drawing geometry from the kernel's numeric params; no weight is computed here.
import type { Primitive } from '@oet/tonnage-core';

export type PreviewView = 'elevation' | 'plan';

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

const num = (p: Primitive, name: string): number | undefined => {
  const v = p.params[name];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};

const pts = (p: Primitive, name: string): [number, number][] | undefined => {
  const v = p.params[name];
  if (!Array.isArray(v)) return undefined;
  const out: [number, number][] = [];
  for (const [a, b] of v) {
    if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b))
      return undefined;
    out.push([a, b]);
  }
  return out.length >= 2 ? out : undefined;
};

const rect = (x: number, y: number, w: number, h: number): Shape => ({ type: 'rect', x, y, w, h });
const circle = (r: number): Shape => ({ type: 'circle', cx: 0, cy: 0, r });
const poly = (points: [number, number][], closed: boolean): Shape => ({ type: 'poly', points, closed });

function arc(R: number, z0: number, z1: number, side: 1 | -1, steps = 24): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const z = z0 + ((z1 - z0) * i) / steps;
    out.push([side * Math.sqrt(Math.max(0, R * R - z * z)), z]);
  }
  return out;
}

/** Shapes of one primitive in `view`, mm; undefined when a dimension it needs is not a number. */
function shapesOf(p: Primitive, view: PreviewView): Shape[] | undefined {
  const plan = view === 'plan';
  switch (p.kind) {
    case 'plate-rect': {
      const [w, h, t] = [num(p, 'w'), num(p, 'h'), num(p, 't')];
      if (w === undefined || h === undefined || t === undefined) return undefined;
      return [plan ? rect(0, 0, w, h) : rect(0, 0, w, t)];
    }
    case 'plate-circle': {
      const [d, t] = [num(p, 'd'), num(p, 't')];
      if (d === undefined || t === undefined) return undefined;
      return [plan ? circle(d / 2) : rect(-d / 2, 0, d, t)];
    }
    case 'plate-polygon': {
      const points = pts(p, 'points');
      const t = num(p, 't');
      if (!points || t === undefined) return undefined;
      if (plan) return [poly(points, true)];
      const xs = points.map(([x]) => x);
      return [rect(Math.min(...xs), 0, Math.max(...xs) - Math.min(...xs), t)];
    }
    case 'annulus': {
      const [od, id, t] = [num(p, 'od'), num(p, 'id'), num(p, 't')];
      if (od === undefined || id === undefined || t === undefined) return undefined;
      if (plan) return [circle(od / 2), circle(id / 2)];
      const w = (od - id) / 2;
      return [rect(-od / 2, 0, w, t), rect(id / 2, 0, w, t)];
    }
    case 'cylinder': {
      const r = num(p, 'r');
      const [d, L, t] = [r === undefined ? num(p, 'd') : 2 * r, num(p, 'L'), num(p, 't')];
      if (d === undefined || L === undefined || t === undefined) return undefined;
      const di = p.params['basis'] === 'OD' ? d - 2 * t : d;
      const dout = di + 2 * t;
      if (plan) return [circle(dout / 2), circle(di / 2)];
      return [rect(-dout / 2, 0, t, L), rect(di / 2, 0, t, L)];
    }
    case 'cone': {
      const [d1, d2] = [num(p, 'd1'), num(p, 'd2')];
      if (d1 === undefined || d2 === undefined) return undefined;
      let h = num(p, 'h');
      const a = num(p, 'halfAngle');
      if (h === undefined && a !== undefined && a > 0 && a < 90)
        h = Math.abs(d1 - d2) / 2 / Math.tan((a * Math.PI) / 180);
      if (h === undefined) return undefined;
      if (plan) return [circle(Math.max(d1, d2) / 2), circle(Math.min(d1, d2) / 2)];
      return [
        poly(
          [
            [-d1 / 2, 0],
            [-d2 / 2, h],
          ],
          false,
        ),
        poly(
          [
            [d1 / 2, 0],
            [d2 / 2, h],
          ],
          false,
        ),
      ];
    }
    case 'sphere-zone': {
      const R = num(p, 'R');
      if (R === undefined || R <= 0) return undefined;
      let z0: number | undefined;
      let z1: number | undefined;
      if (p.params['z_top'] !== undefined || p.params['z_bot'] !== undefined) {
        z0 = num(p, 'z_bot');
        z1 = num(p, 'z_top');
      } else {
        const [dt, db] = [num(p, 'd_top'), num(p, 'd_bot')];
        if (dt !== undefined && db !== undefined && dt <= 2 * R && db <= 2 * R) {
          z1 = Math.sqrt(R * R - (dt / 2) ** 2);
          z0 = Math.sqrt(R * R - (db / 2) ** 2);
        }
      }
      if (z0 === undefined || z1 === undefined) return undefined;
      const [lo, hi] = [Math.min(z0, z1), Math.max(z0, z1)];
      if (plan) {
        const r = (z: number) => Math.sqrt(Math.max(0, R * R - z * z));
        const rs = [r(lo), r(hi)].filter((x) => x > 0);
        return rs.map(circle);
      }
      return [poly(arc(R, lo, hi, -1), false), poly(arc(R, lo, hi, 1), false)];
    }
    case 'torus': {
      const bend = num(p, 'bendR');
      const angle = num(p, 'angleDeg');
      if (bend !== undefined && angle !== undefined)
        return [
          poly(
            Array.from({ length: 25 }, (_, i) => {
              const a = (angle * Math.PI * i) / 24 / 180;
              return [bend * Math.cos(a), bend * Math.sin(a)];
            }),
            false,
          ),
        ];
      const [dm, pitch] = [num(p, 'Dm'), num(p, 'pitch')];
      if (dm === undefined || pitch === undefined) return undefined;
      const turns = num(p, 'turns') ?? (num(p, 'H') !== undefined ? num(p, 'H')! / pitch : undefined);
      if (turns === undefined || turns <= 0) return undefined;
      if (plan) return [circle(dm / 2)];
      const n = Math.min(Math.ceil(turns), 60);
      const zig: [number, number][] = [];
      for (let i = 0; i <= 2 * n; i++)
        zig.push([(i % 2 === 0 ? -1 : 1) * (dm / 2), Math.min(i / 2, turns) * pitch]);
      return [poly(zig, false)];
    }
    case 'revolve': {
      const profile = pts(p, 'profile');
      if (!profile) return undefined;
      const solid = p.params['t'] === undefined;
      if (plan) {
        const rs = profile.map(([r]) => Math.abs(r));
        const out = [circle(Math.max(...rs))];
        if (Math.min(...rs) > 0) out.push(circle(Math.min(...rs)));
        return out;
      }
      return [
        poly(profile, solid),
        poly(
          profile.map(([r, z]) => [-r, z]),
          solid,
        ),
      ];
    }
    case 'extrude': {
      const profile = pts(p, 'profile');
      const L = num(p, 'L');
      if (!profile || L === undefined) return undefined;
      if (plan) return [poly(profile, true)];
      const xs = profile.map(([x]) => x);
      return [rect(Math.min(...xs), 0, Math.max(...xs) - Math.min(...xs), L)];
    }
    case 'tube': {
      const [od, L] = [num(p, 'od'), num(p, 'L')];
      if (od === undefined || L === undefined) return undefined;
      return [rect(0, 0, L, od)];
    }
    case 'head': {
      const [d, t] = [num(p, 'd'), num(p, 't')];
      if (d === undefined || t === undefined) return undefined;
      if (plan) return [circle(d / 2)];
      const depth = p.params['type'] === 'head-hemi' ? d / 2 : p.params['type'] === 'head-flat' ? 0 : d / 4;
      return [
        poly(
          Array.from({ length: 25 }, (_, i) => {
            const a = (Math.PI * i) / 24;
            return [(-d / 2) * Math.cos(a), depth * Math.sin(a)];
          }),
          false,
        ),
      ];
    }
    case 'helicoid': {
      const [od, id, pitch, turns] = [num(p, 'od'), num(p, 'id'), num(p, 'pitch'), num(p, 'turns')];
      if (od === undefined || id === undefined || pitch === undefined || turns === undefined)
        return undefined;
      return plan ? [circle(od / 2), circle(id / 2)] : [rect(-od / 2, 0, od, pitch * turns)];
    }
    case 'bar':
    case 'pipe':
    case 'section': {
      const ring = num(p, 'Dm');
      if (p.kind === 'bar' && ring !== undefined)
        return [plan ? circle(ring / 2) : rect(-ring / 2, 0, ring, num(p, 'h') ?? num(p, 't') ?? 1)];
      const L = num(p, 'L');
      if (L === undefined) return undefined;
      return [
        poly(
          [
            [0, 0],
            [L, 0],
          ],
          false,
        ),
      ];
    }
    case 'fixed':
    case 'area':
    case 'volume':
      return [];
  }
}

/** Drawing of one expanded primitive. `idPrefix` is stripped from the label (`preview:web` → `web`). */
export function primitiveGlyph(p: Primitive, view: PreviewView, idPrefix = 'preview'): Glyph {
  const shapes = shapesOf(p, view);
  const label = p.id.startsWith(`${idPrefix}:`) ? p.id.slice(idPrefix.length + 1) : p.id;
  return {
    id: p.id,
    label,
    qty: p.qty,
    negative: p.qty < 0,
    shapes: shapes ?? [],
    toScale: shapes !== undefined && shapes.length > 0,
  };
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

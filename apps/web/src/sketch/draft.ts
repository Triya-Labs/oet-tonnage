// Drafting layer of the sketches (ADR-0104, UI-DESIGN §4 Sketch): dimension lines with extension lines and
// arrowheads, numbered nozzle balloons with leaders, the centre-of-gravity symbol, and the rule that no two
// labels overlap. Pure geometry in sketch coordinates (mm, the space of `geometry.ts` and `fittings.ts`): every
// position comes from the kernel's layout, nothing is weighed here, and the result is deterministic, so a
// label that was placed stays put when another row changes.
import type { BodyLayout } from '@oet/tonnage-core';
import type { Bounds, Fittings, NozzleMark } from './fittings';
import { TL_OVERHANG } from './geometry';

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
const pt = (x: number, y: number): string => `${r1(x)} ${r1(y)}`;

/** Glyph advance of the sketch's mono face, in em (IBM Plex Mono 0.6, rounded up a little for fallbacks). */
const ADVANCE = 0.62;
export const textWidth = (text: string, fontSize: number): number => [...text].length * ADVANCE * fontSize;

/** Clearance kept between two labels, as a share of the label size. */
const PAD = 0.2;

export const overlaps = (a: Bounds, b: Bounds, pad = 0): boolean =>
  a.minX < b.maxX + pad && b.minX < a.maxX + pad && a.minY < b.maxY + pad && b.minY < a.maxY + pad;

export function union(boxes: readonly Bounds[]): Bounds | undefined {
  let out: Bounds | undefined;
  for (const b of boxes)
    out = out
      ? {
          minX: Math.min(out.minX, b.minX),
          minY: Math.min(out.minY, b.minY),
          maxX: Math.max(out.maxX, b.maxX),
          maxY: Math.max(out.maxY, b.maxY),
        }
      : { ...b };
  return out;
}

// ---------------------------------------------------------------------------------------------- balloons

export interface Balloon {
  rowId: string;
  text: string;
  cx: number;
  cy: number;
  r: number;
  fontSize: number;
  /** Line from the end of the nozzle tick to the balloon's rim. */
  leader: string;
  /** Moved off its first position to keep clear of another label or mark. */
  nudged: boolean;
  /** No clear place was found: it is not drawn (the tick keeps its tooltip). Never overlaps anything. */
  hidden: boolean;
  /** What it occupies (the circle's box). */
  box: Bounds;
}

/** Candidate offsets of a balloon: further out along the tick (0, 2, 4 label sizes), then sideways in steps. */
const OUT_STEPS = [0, 2, 4];
const SIDE_STEP = 0.6;
const SIDE_COUNT = 12;

/**
 * One balloon per nozzle, in the order given. Each starts just beyond its tick; if that spot overlaps a mark,
 * an earlier balloon or another tick it moves along the tick, then sideways, taking the first free spot of a
 * fixed sequence (so earlier rows never move because of later ones). With no free spot it is hidden.
 */
export function placeBalloons(
  marks: readonly Pick<NozzleMark, 'rowId' | 'mark' | 'tip' | 'dir'>[],
  labelSize: number,
  obstacles: readonly Bounds[],
): Balloon[] {
  const ls = labelSize;
  const placed: Bounds[] = [];
  return marks.map((m) => {
    const text = m.mark;
    const fontSize = ls;
    const r = Math.max(0.95 * ls, textWidth(text, fontSize) / 2 + 0.35 * ls);
    const perp = { x: -m.dir.y, y: m.dir.x };
    const at = (out: number, side: number) => ({
      cx: m.tip.x + m.dir.x * (0.5 * ls + r + out * ls) + perp.x * side * ls,
      cy: m.tip.y + m.dir.y * (0.5 * ls + r + out * ls) + perp.y * side * ls,
    });
    const boxOf = (c: { cx: number; cy: number }): Bounds => ({
      minX: c.cx - r,
      minY: c.cy - r,
      maxX: c.cx + r,
      maxY: c.cy + r,
    });
    const free = (b: Bounds) => ![...obstacles, ...placed].some((o) => overlaps(b, o, PAD * ls));
    let chosen: { cx: number; cy: number } | undefined;
    let nudged = false;
    search: for (const out of OUT_STEPS) {
      for (let j = 0; j <= SIDE_COUNT; j++) {
        for (const sign of j === 0 ? [1] : [1, -1]) {
          const c = at(out, sign * j * SIDE_STEP);
          if (free(boxOf(c))) {
            chosen = c;
            nudged = out !== 0 || j !== 0;
            break search;
          }
        }
      }
    }
    const c = chosen ?? at(0, 0);
    const box = boxOf(c);
    if (chosen) placed.push(box);
    const dx = c.cx - m.tip.x;
    const dy = c.cy - m.tip.y;
    const d = Math.hypot(dx, dy) || 1;
    const leader = `M${pt(m.tip.x, m.tip.y)} L${pt(c.cx - (dx / d) * r, c.cy - (dy / d) * r)}`;
    return {
      rowId: m.rowId,
      text,
      cx: r1(c.cx),
      cy: r1(c.cy),
      r: r1(r),
      fontSize,
      leader,
      nudged,
      hidden: !chosen,
      box,
    };
  });
}

// ---------------------------------------------------------------------------------------------- dimensions

export type DimKind = 'tl' | 'overall' | 'id' | 'shell' | 'diameter';

export interface Dimension {
  kind: DimKind;
  valueMm: number;
  text: string;
  /** The dimension line between its arrowheads. */
  line: { x1: number; y1: number; x2: number; y2: number };
  /** Extension lines (one open path). */
  ext: string;
  /** Two closed arrowheads (one path). */
  arrows: string;
  label: { x: number; y: number; rotate: 0 | -90; fontSize: number };
  /** What the text occupies. */
  box: Bounds;
}

const ARROW_LEN = 0.8;
const ARROW_HALF = 0.17;
const EXT_OVERSHOOT = 0.5;

function arrowhead(x: number, y: number, dx: number, dy: number, len: number): string {
  // Tip at (x, y), pointing along −(dx, dy); the base sits `len` back along (dx, dy).
  const bx = x + dx * len;
  const by = y + dy * len;
  const px = -dy * len * ARROW_HALF * 2;
  const py = dx * len * ARROW_HALF * 2;
  return `M${pt(x, y)} L${pt(bx + px / 2, by + py / 2)} L${pt(bx - px / 2, by - py / 2)} Z`;
}

/**
 * A dimension along x between `a` and `b`, its line at `lineY`; extension lines run from `fromY` (one per end)
 * to just past the line. The text sits above the line, centred.
 */
export function hDim(
  kind: DimKind,
  valueMm: number,
  text: string,
  a: number,
  b: number,
  lineY: number,
  fromY: readonly [number, number],
  ls: number,
): Dimension {
  const [x1, x2] = a <= b ? [a, b] : [b, a];
  const fs = 1.1 * ls;
  const arrow = Math.min(ARROW_LEN * ls, (x2 - x1) / 3);
  const over = EXT_OVERSHOOT * ls;
  const ext = [x1, x2]
    .map((x, i) => {
      const from = fromY[i]!;
      const end = lineY + Math.sign(lineY - from || 1) * over;
      return `M${pt(x, from)} L${pt(x, end)}`;
    })
    .join(' ');
  const w = textWidth(text, fs);
  const ty = lineY - 0.3 * ls;
  const cx = (x1 + x2) / 2;
  return {
    kind,
    valueMm,
    text,
    line: { x1: r1(x1), y1: r1(lineY), x2: r1(x2), y2: r1(lineY) },
    ext,
    arrows: `${arrowhead(x1, lineY, 1, 0, arrow)} ${arrowhead(x2, lineY, -1, 0, arrow)}`,
    label: { x: r1(cx), y: r1(ty), rotate: 0, fontSize: r1(fs) },
    box: { minX: cx - w / 2, minY: ty - fs, maxX: cx + w / 2, maxY: ty + 0.25 * fs },
  };
}

/** A dimension along y between `a` and `b`, its line at `lineX`; the text is left of the line, rotated −90°. */
export function vDim(
  kind: DimKind,
  valueMm: number,
  text: string,
  a: number,
  b: number,
  lineX: number,
  fromX: readonly [number, number],
  ls: number,
): Dimension {
  const [y1, y2] = a <= b ? [a, b] : [b, a];
  const fs = 1.1 * ls;
  const arrow = Math.min(ARROW_LEN * ls, (y2 - y1) / 3);
  const over = EXT_OVERSHOOT * ls;
  const ext = [y1, y2]
    .map((y, i) => {
      const from = fromX[i]!;
      const end = lineX + Math.sign(lineX - from || 1) * over;
      return `M${pt(from, y)} L${pt(end, y)}`;
    })
    .join(' ');
  const w = textWidth(text, fs);
  const tx = lineX - 0.3 * ls;
  const cy = (y1 + y2) / 2;
  return {
    kind,
    valueMm,
    text,
    line: { x1: r1(lineX), y1: r1(y1), x2: r1(lineX), y2: r1(y2) },
    ext,
    arrows: `${arrowhead(lineX, y1, 0, 1, arrow)} ${arrowhead(lineX, y2, 0, -1, arrow)}`,
    label: { x: r1(tx), y: r1(cy), rotate: -90, fontSize: r1(fs) },
    box: { minX: tx - fs, minY: cy - w / 2, maxX: tx + 0.25 * fs, maxY: cy + w / 2 },
  };
}

/** Distance of the first dimension line from the drawing, and between lines, in label sizes. */
export const DIM_OFFSET = 2.2;
export const DIM_STEP = 2.8;

// ---------------------------------------------------------------------------------------------- CG symbol

export interface CgMark {
  cx: number;
  cy: number;
  r: number;
  /** Circle and cross (open paths, drawn as lines). */
  d: string;
  /** The two filled quadrants. */
  fill: string;
  box: Bounds;
}

/** The quartered-circle centre-of-gravity symbol at (cx, cy), radius `r`. */
export function cgMark(cx: number, cy: number, r: number): CgMark {
  const circle = `M${pt(cx - r, cy)} A${pt(r, r)} 0 1 0 ${pt(cx + r, cy)} A${pt(r, r)} 0 1 0 ${pt(cx - r, cy)}`;
  const cross = `M${pt(cx - 1.5 * r, cy)} L${pt(cx + 1.5 * r, cy)} M${pt(cx, cy - 1.5 * r)} L${pt(cx, cy + 1.5 * r)}`;
  // Upper-right and lower-left quadrants filled.
  const quad = (sx: number, sy: number) =>
    `M${pt(cx, cy)} L${pt(cx + sx * r, cy)} A${pt(r, r)} 0 0 ${sx * sy > 0 ? 1 : 0} ${pt(cx, cy + sy * r)} Z`;
  return {
    cx: r1(cx),
    cy: r1(cy),
    r: r1(r),
    d: `${circle} ${cross}`,
    fill: `${quad(1, -1)} ${quad(-1, 1)}`,
    box: { minX: cx - 1.5 * r, minY: cy - 1.5 * r, maxX: cx + 1.5 * r, maxY: cy + 1.5 * r },
  };
}

// ---------------------------------------------------------------------------------------------- vessel layer

export interface VesselDraft {
  balloons: Balloon[];
  dims: Dimension[];
  cg: CgMark | undefined;
  /** Everything drawn, including the dimension lines: the view grows to hold it. */
  bounds: Bounds;
}

export interface VesselDraftInput {
  layout: BodyLayout;
  fittings: Fittings;
  /** ID of the widest shell, mm (the kernel's `elementDiameters`); without it no ID dimension is drawn. */
  insideDiameterMm?: number | undefined;
  /** Axial position of the centre of gravity from the layout datum, mm: drawn only when the kernel gives one. */
  cgMm?: number | undefined;
  /**
   * The CG's offset across the axis in the drawing plane, mm (`sketchCg`: vertical bodies towards 90°, horizontal
   * bodies down); omitted → on the axis.
   */
  cgAcrossMm?: number | undefined;
  /** Dimension text for a kind and a length in mm (the caller formats, so units and locale stay in the UI). */
  text: (kind: DimKind, valueMm: number) => string;
}

/**
 * Balloons, dimensions and the CG mark of a vessel or exchanger elevation. Vertical vessels get TL–TL and overall
 * on the left and the ID above; horizontal ones TL–TL and overall below and the ID on the right: always outside
 * everything else drawn, stacked outwards.
 */
export function vesselDraft(input: VesselDraftInput): VesselDraft {
  const { layout, fittings } = input;
  const vertical = layout.orientation === 'vertical';
  const ls = fittings.labelSize;
  const R = layout.maxRadius;
  const tlHalf = R * (1 + TL_OVERHANG);
  const tls = layout.tangentLines;
  const axial = (z: number, s: number): [number, number] => (vertical ? [s, -z] : [z, s]);

  // The axis position of the CG, if any: an obstacle for the balloons.
  const cg =
    input.cgMm !== undefined && Number.isFinite(input.cgMm)
      ? (() => {
          const [x, y] = axial(input.cgMm, input.cgAcrossMm ?? 0);
          return cgMark(x, y, 0.6 * ls);
        })()
      : undefined;

  const ticks = fittings.nozzles.map((m) => m.box);
  const body: Bounds = vertical
    ? { minX: -tlHalf, minY: -layout.max, maxX: tlHalf, maxY: -layout.min }
    : { minX: layout.min, minY: -tlHalf, maxX: layout.max, maxY: tlHalf };
  const balloons = placeBalloons(fittings.nozzles, ls, [...ticks, ...(cg ? [cg.box] : [])]);
  const shown = balloons.filter((b) => !b.hidden);

  const base = union([body, ...(fittings.bounds ? [fittings.bounds] : []), ...shown.map((b) => b.box)])!;
  const off = DIM_OFFSET * ls;
  const step = DIM_STEP * ls;
  const dims: Dimension[] = [];
  const tl0 = tls[0] ?? layout.min;
  const tl1 = tls[tls.length - 1] ?? layout.max;
  const overall = layout.max - layout.min;
  const hasTl = tls.length >= 2;
  const id = input.insideDiameterMm;
  if (vertical) {
    let x = base.minX - off;
    if (hasTl) {
      dims.push(vDim('tl', tl1 - tl0, input.text('tl', tl1 - tl0), -tl1, -tl0, x, [-tlHalf, -tlHalf], ls));
      x -= step;
    }
    dims.push(
      vDim(
        'overall',
        overall,
        input.text('overall', overall),
        -layout.max,
        -layout.min,
        x,
        [-tlHalf, -tlHalf],
        ls,
      ),
    );
    if (id !== undefined && id > 0)
      dims.push(hDim('id', id, input.text('id', id), -id / 2, id / 2, base.minY - off, [-tl1, -tl1], ls));
  } else {
    let y = base.maxY + off;
    if (hasTl) {
      dims.push(hDim('tl', tl1 - tl0, input.text('tl', tl1 - tl0), tl0, tl1, y, [tlHalf, tlHalf], ls));
      y += step;
    }
    dims.push(
      hDim(
        'overall',
        overall,
        input.text('overall', overall),
        layout.min,
        layout.max,
        y,
        [tlHalf, tlHalf],
        ls,
      ),
    );
    if (id !== undefined && id > 0)
      dims.push(vDim('id', id, input.text('id', id), -id / 2, id / 2, base.maxX + off, [tl1, tl1], ls));
  }

  // Every dimension's text box and linework extends the view; they are stacked outside `base`, so they only grow it.
  const edge = [...dims.map((d) => d.box), ...dims.map(dimBounds)];
  const bounds = union([base, ...edge, ...(cg ? [cg.box] : [])])!;
  return { balloons, dims, cg, bounds };
}

/** Linework of a dimension (line, arrowheads and the extension lines' reach). */
export function dimBounds(d: Dimension): Bounds {
  const nums = (d.ext.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const xs = [d.line.x1, d.line.x2];
  const ys = [d.line.y1, d.line.y2];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    xs.push(nums[i]!);
    ys.push(nums[i + 1]!);
  }
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * Labels that must not overlap, for the tests and the e2e check: the text boxes of the dimensions, the visible
 * balloons and the CG mark.
 */
export function labelBoxes(d: {
  balloons: readonly Balloon[];
  dims: readonly Dimension[];
  cg?: CgMark | undefined;
}): Bounds[] {
  return [
    ...d.dims.map((x) => x.box),
    ...d.balloons.filter((b) => !b.hidden).map((b) => b.box),
    ...(d.cg ? [d.cg.box] : []),
  ];
}

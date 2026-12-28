// The drawing of one piece on the custom part sheet (M9 step 4, ADR-0132): the view that shows its sizes best, in mm
// with y up, and the dimensions to draw on it. Pure drawing geometry from the kernel's worked-out numbers; nothing here
// computes a weight. Members much longer than they are wide are drawn as their cross-section.
import type { Primitive } from '@oet/tonnage-core';
import type { StringKey } from '../app/i18n';
import type { Shape } from '../parts/preview';

export interface Dim {
  /** Ends of the measured length, mm. Drawn outside the drawing on `side`, `level` rows out. */
  from: number;
  to: number;
  side: 'below' | 'above' | 'left' | 'right';
  level: number;
  label: StringKey;
  mm: number;
}

export interface Picture {
  shapes: Shape[];
  dims: Dim[];
  /** A dash-dot centre line at x = 0. */
  axis?: true;
}

type P2 = [number, number];
const rect = (x: number, y: number, w: number, h: number): Shape => ({ type: 'rect', x, y, w, h });
const circle = (r: number): Shape => ({ type: 'circle', cx: 0, cy: 0, r });
const poly = (points: P2[], closed = true): Shape => ({ type: 'poly', points, closed });

/** Points of an arc of radius r from `a0` to `a1` degrees. */
const arc = (r: number, a0: number, a1: number, n = 48): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

/** A band between two radii over `sweep` degrees, symmetric about the vertical. */
const sector = (ro: number, ri: number, sweep: number): Shape => {
  const [a0, a1] = [90 - sweep / 2, 90 + sweep / 2];
  return poly([...arc(ro, a0, a1), ...arc(ri, a1, a0)]);
};

const across = (from: number, to: number, label: StringKey, level = 0, mm = Math.abs(to - from)): Dim => ({
  from,
  to,
  side: 'below',
  level,
  label,
  mm,
});
const up = (from: number, to: number, label: StringKey, level = 0, mm = Math.abs(to - from)): Dim => ({
  from,
  to,
  side: 'left',
  level,
  label,
  mm,
});

const extent = (points: readonly P2[]) => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

/** The drawing of an expanded piece, or undefined when it has none (a weight) or its sizes make no shape. */
export function pictureOf(p: Primitive): Picture | undefined {
  const pic = draw(p);
  const finite = pic?.shapes.every((s) =>
    s.type === 'rect'
      ? [s.x, s.y, s.w, s.h].every(Number.isFinite) && s.w >= 0 && s.h >= 0
      : s.type === 'circle'
        ? s.r > 0
        : s.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)),
  );
  return pic && pic.shapes.length > 0 && finite ? pic : undefined;
}

function draw(p: Primitive): Picture | undefined {
  const n = (name: string): number => {
    const v = p.params[name];
    return typeof v === 'number' ? v : NaN;
  };
  const has = (name: string) => p.params[name] !== undefined;
  const points = (name: string): P2[] | undefined => {
    const v = p.params[name];
    if (!Array.isArray(v) || v.length < 2) return undefined;
    return v.every((c) => typeof c[0] === 'number' && typeof c[1] === 'number') ? (v as P2[]) : undefined;
  };
  switch (p.kind) {
    case 'plate-rect': {
      const [w, h] = [n('w'), n('h')];
      return {
        shapes: [rect(0, 0, h, w)],
        dims: [across(0, h, 'customPart.f.length'), up(0, w, 'customPart.f.width')],
      };
    }
    case 'plate-circle': {
      const r = n('d') / 2;
      if (!has('cut')) return { shapes: [circle(r)], dims: [across(-r, r, 'customPart.f.dia')] };
      const cut = n('cut');
      if (!(cut >= 0 && cut < 2 * r)) return undefined;
      const a = (Math.asin((r - cut) / r) * 180) / Math.PI;
      return {
        shapes: [poly(arc(r, 180 - a, 360 + a))],
        dims: [across(-r, r, 'customPart.f.dia'), up(r - cut, r, 'customPart.f.cut')],
      };
    }
    case 'plate-polygon': {
      const pts = points('points');
      if (!pts) return undefined;
      const e = extent(pts);
      return {
        shapes: [poly(pts)],
        dims: [across(e.x0, e.x1, 'customPart.f.width'), up(e.y0, e.y1, 'customPart.f.height')],
      };
    }
    case 'annulus': {
      const [ro, ri] = [n('od') / 2, n('id') / 2];
      if (!(ro > ri && ri >= 0)) return undefined;
      const sweep = has('sweepDeg') ? n('sweepDeg') : 360;
      if (sweep < 360) {
        return { shapes: [sector(ro, ri, sweep)], dims: [up(ri, ro, 'customPart.f.width')] };
      }
      return {
        shapes: ri > 0 ? [circle(ro), circle(ri)] : [circle(ro)],
        dims: [across(-ri, ri, 'customPart.f.id'), across(-ro, ro, 'customPart.f.od', 1)],
      };
    }
    case 'cylinder': {
      const given = has('r') ? 2 * n('r') : n('d');
      const [t, L] = [n('t'), n('L')];
      const outside = p.params['basis'] === 'OD';
      const ro = outside ? given / 2 : given / 2 + t;
      const ri = ro - t;
      if (!(ri >= 0)) return undefined;
      const sweep = has('sweepDeg') ? n('sweepDeg') : 360;
      if (sweep < 360) {
        const half = sweep >= 180 ? ro : ro * Math.sin((sweep * Math.PI) / 360);
        return {
          shapes: [sector(ro, ri, sweep)],
          dims: [across(-half, half, 'customPart.f.width')],
        };
      }
      const r = outside ? ro : ri;
      return {
        shapes: [rect(-ro, 0, t, L), rect(ri, 0, t, L)],
        dims: [
          across(-r, r, outside ? 'customPart.f.od' : 'customPart.f.id'),
          up(0, L, 'customPart.f.length'),
        ],
        axis: true,
      };
    }
    case 'cone': {
      const [r1, r2, h, t] = [n('d1') / 2, n('d2') / 2, n('h'), n('t')];
      const side = (s: 1 | -1): Shape =>
        poly([
          [s * r1, 0],
          [s * r2, h],
          [s * Math.max(0, r2 - t), h],
          [s * Math.max(0, r1 - t), 0],
        ]);
      return {
        shapes: [side(-1), side(1)],
        dims: [
          across(-r1, r1, 'customPart.f.dia'),
          up(0, h, 'customPart.f.height'),
          { ...across(-r2, r2, 'customPart.f.smallDia'), side: 'above' },
        ],
        axis: true,
      };
    }
    case 'sphere-zone': {
      const R = n('R');
      const [rb, rt] = has('d_bot') ? [n('d_bot') / 2, n('d_top') / 2] : [NaN, NaN];
      if (!(rb <= R && rt <= rb && rt >= 0)) return undefined;
      const angle = (r: number) => (Math.asin(r / R) * 180) / Math.PI;
      const [ab, at] = [angle(rb), angle(rt)];
      const t = n('t');
      const side = (s: 1 | -1): Shape =>
        poly([...arc(R + t, 90 - s * at, 90 - s * ab), ...arc(R, 90 - s * ab, 90 - s * at)]);
      const lift = Math.sqrt(R * R - rb * rb);
      const down = (s: Shape): Shape =>
        s.type === 'poly' ? { ...s, points: s.points.map(([x, y]) => [x, y - lift]) } : s;
      const top = Math.sqrt(R * R - rt * rt) - lift;
      return {
        shapes: [down(side(-1)), down(side(1))],
        dims: [
          across(-rb, rb, 'customPart.f.od'),
          ...(rt > 0 ? [{ ...across(-rt, rt, 'customPart.f.hole'), side: 'above' as const }] : []),
          up(0, top, 'customPart.f.height'),
        ],
        axis: true,
      };
    }
    case 'head': {
      const [d, t] = [n('d'), n('t')];
      const outside = p.params['basis'] === 'OD';
      const ri = outside ? d / 2 - t : d / 2;
      const ro = ri + t;
      const sf = has('sf') ? n('sf') : 0;
      if (!(ri > 0)) return undefined;
      const type = p.params['type'];
      const depth =
        type === 'head-hemi' ? ri : type === 'head-flat' ? 0 : type === 'head-tori' ? 0.194 * 2 * ri : ri / 2;
      const curve = (r: number, h: number): P2[] => [
        [r, 0],
        ...arc(1, 0, 180).map(([x, y]): P2 => [x * r, sf + y * h]),
        [-r, 0],
      ];
      const r = outside ? ro : ri;
      return {
        shapes: [poly([...curve(ro, depth + t), ...curve(ri, depth).reverse()])],
        dims: [
          across(-r, r, outside ? 'customPart.f.od' : 'customPart.f.id'),
          ...(sf > 0 ? [up(0, sf, 'customPart.f.straight')] : []),
        ],
        axis: true,
      };
    }
    case 'helicoid': {
      const [ro, ri, pitch, turns] = [n('od') / 2, n('id') / 2, n('pitch'), n('turns')];
      const H = pitch * turns;
      if (!(ro > ri) || !(H > 0)) return undefined;
      const wave = (r: number): P2[] => {
        const k = Math.max(24, Math.ceil(Math.min(turns, 40) * 24));
        return Array.from({ length: k + 1 }, (_, i): P2 => {
          const a = (2 * Math.PI * turns * i) / k;
          return [r * Math.cos(a), (H * i) / k];
        });
      };
      return {
        shapes: [poly([...wave(ro), ...wave(ri).reverse()])],
        dims: [across(-ro, ro, 'customPart.f.od'), up(0, Math.min(pitch, H), 'customPart.f.pitch')],
        axis: true,
      };
    }
    case 'torus': {
      const od = n('od');
      if (has('bendR')) {
        const [R, a] = [n('bendR'), n('angleDeg')];
        if (!(a > 0)) return undefined;
        const [ro, ri] = [R + od / 2, Math.max(0, R - od / 2)];
        return {
          shapes: [poly([...arc(ro, 0, a), ...arc(ri, a, 0)])],
          dims: [across(0, R, 'customPart.f.bendR'), across(ri, ro, 'customPart.f.od', 1, od)],
        };
      }
      const [r, pitch, turns] = [n('Dm') / 2, n('pitch'), n('turns')];
      if (!(turns > 0) || !(r > 0)) return undefined;
      const k = Math.min(Math.ceil(turns), 40);
      const shapes: Shape[] = Array.from({ length: k }, (_, i) =>
        poly([
          [-r, i * pitch + od / 2],
          [r, i * pitch + pitch / 2 + od / 2],
          [r, i * pitch + pitch / 2 - od / 2],
          [-r, i * pitch - od / 2],
        ]),
      );
      return {
        shapes,
        dims: [across(-r, r, 'customPart.f.coilDia'), ...(k > 1 ? [up(0, pitch, 'customPart.f.pitch')] : [])],
        axis: true,
      };
    }
    case 'revolve': {
      const pts = points('profile');
      if (!pts) return undefined;
      const e = extent(pts);
      const solid = !has('t');
      const r = Math.max(Math.abs(e.x0), Math.abs(e.x1));
      return {
        shapes: [
          poly(pts, solid),
          poly(
            pts.map(([x, y]): P2 => [-x, y]),
            solid,
          ),
        ],
        dims: [across(-r, r, 'customPart.f.od'), up(e.y0, e.y1, 'customPart.f.height')],
        axis: true,
      };
    }
    case 'extrude': {
      const pts = points('profile');
      if (!pts) return undefined;
      const e = extent(pts);
      return {
        shapes: [poly(pts, !has('t'))],
        dims: [across(e.x0, e.x1, 'customPart.f.width'), up(e.y0, e.y1, 'customPart.f.height')],
      };
    }
    case 'bar': {
      const shape = p.params['shape'];
      if (has('Dm')) {
        const r = n('Dm') / 2;
        // A flat ring stands on edge or lies flat; it is drawn on its centre line with its thickness.
        const t = shape === 'round' ? n('d') : shape === 'flat' ? n('t') : n('w');
        if (!(r > t / 2)) return undefined;
        return {
          shapes: [circle(r + t / 2), circle(r - t / 2)],
          dims: [across(-r, r, 'customPart.f.ringDia')],
        };
      }
      const [w, h, t] = [n('w'), n('h'), n('t')];
      if (shape === 'round') {
        const r = n('d') / 2;
        return { shapes: [circle(r)], dims: [across(-r, r, 'customPart.f.dia')] };
      }
      if (shape === 'flat')
        return {
          shapes: [rect(0, 0, w, t)],
          dims: [across(0, w, 'customPart.f.width'), up(0, t, 'customPart.f.t')],
        };
      if (shape === 'square')
        return { shapes: [rect(0, 0, w, w)], dims: [across(0, w, 'customPart.f.side')] };
      const dims = [
        across(0, w, shape === 'tee' ? 'customPart.f.flange' : 'customPart.f.width'),
        up(0, h, 'customPart.f.height'),
      ];
      if (shape === 'tee') return { shapes: [rect(0, h - t, w, t), rect((w - t) / 2, 0, t, h - t)], dims };
      return { shapes: [rect(0, 0, w, h), rect(t, t, w - 2 * t, h - 2 * t)], dims };
    }
    case 'tube':
    case 'pipe':
    case 'section':
    case 'fixed':
    case 'area':
    case 'volume':
      return undefined;
  }
}

export interface PlacedDim {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Ends on the drawing the witness lines start from. */
  w1: P2;
  w2: P2;
  tx: number;
  ty: number;
  vertical: boolean;
  dim: Dim;
}

const ROW = 24;

/** The picture placed in a `width × height` box: shapes in px with y down, dimension lines outside them. */
export function placePicture(
  pic: Picture,
  width: number,
  height: number,
): { shapes: Shape[]; dims: PlacedDim[]; axis?: { x: number; y1: number; y2: number } } {
  const all = pic.shapes.flatMap((s): P2[] =>
    s.type === 'poly'
      ? s.points
      : s.type === 'rect'
        ? [
            [s.x, s.y],
            [s.x + s.w, s.y + s.h],
          ]
        : [
            [s.cx - s.r, s.cy - s.r],
            [s.cx + s.r, s.cy + s.r],
          ],
  );
  // A dimension may reach past the drawing: the height cut off a disc, the diameter of an arc.
  const plain = extent(all);
  const reach = (upright: boolean) =>
    pic.dims
      .filter((d) => (d.side === 'left' || d.side === 'right') === upright)
      .flatMap((d) => [d.from, d.to]);
  const e = {
    x0: Math.min(plain.x0, ...reach(false)),
    x1: Math.max(plain.x1, ...reach(false)),
    y0: Math.min(plain.y0, ...reach(true)),
    y1: Math.max(plain.y1, ...reach(true)),
  };
  const rows = (side: Dim['side']) =>
    Math.max(0, ...pic.dims.filter((d) => d.side === side).map((d) => d.level + 1));
  const m = {
    left: 14 + rows('left') * ROW * 1.2,
    right: 14 + rows('right') * ROW * 1.2,
    top: 14 + rows('above') * ROW,
    bottom: 14 + rows('below') * ROW,
  };
  const [w, h] = [Math.max(e.x1 - e.x0, 1e-6), Math.max(e.y1 - e.y0, 1e-6)];
  const scale = Math.min((width - m.left - m.right) / w, (height - m.top - m.bottom) / h);
  const x0 = m.left + (width - m.left - m.right - w * scale) / 2;
  const y0 = m.top + (height - m.top - m.bottom - h * scale) / 2;
  const X = (x: number) => x0 + (x - e.x0) * scale;
  const Y = (y: number) => y0 + (e.y1 - y) * scale;
  const [left, right, top, bottom] = [X(e.x0), X(e.x1), Y(e.y1), Y(e.y0)];
  const shapes = pic.shapes.map((s): Shape =>
    s.type === 'rect'
      ? { type: 'rect', x: X(s.x), y: Y(s.y + s.h), w: Math.max(s.w * scale, 1), h: Math.max(s.h * scale, 1) }
      : s.type === 'circle'
        ? { type: 'circle', cx: X(s.cx), cy: Y(s.cy), r: s.r * scale }
        : { type: 'poly', closed: s.closed, points: s.points.map(([x, y]) => [X(x), Y(y)]) },
  );
  const dims = pic.dims.map((dim): PlacedDim => {
    const off = 14 + dim.level * ROW;
    if (dim.side === 'below' || dim.side === 'above') {
      const y = dim.side === 'below' ? bottom + off : top - off;
      const from = dim.side === 'below' ? bottom : top;
      const [x1, x2] = [X(dim.from), X(dim.to)];
      return {
        x1,
        x2,
        y1: y,
        y2: y,
        w1: [x1, from],
        w2: [x2, from],
        tx: (x1 + x2) / 2,
        ty: dim.side === 'below' ? y + 13 : y - 5,
        vertical: false,
        dim,
      };
    }
    const x = dim.side === 'left' ? left - off : right + off;
    const from = dim.side === 'left' ? left : right;
    const [y1, y2] = [Y(dim.from), Y(dim.to)];
    return {
      x1: x,
      x2: x,
      y1,
      y2,
      w1: [from, y1],
      w2: [from, y2],
      tx: x - 5,
      ty: (y1 + y2) / 2,
      vertical: true,
      dim,
    };
  });
  return {
    shapes,
    dims,
    ...(pic.axis ? { axis: { x: X(0), y1: top - 6, y2: bottom + 6 } } : {}),
  };
}

/** Filled as one path so the inside of a ring stays empty. */
export const pathOf = (shapes: readonly Shape[]): string | undefined => {
  if (!shapes.every((s) => s.type === 'circle')) return undefined;
  return shapes
    .map((s) =>
      s.type === 'circle'
        ? `M${s.cx - s.r} ${s.cy}a${s.r} ${s.r} 0 1 0 ${2 * s.r} 0a${s.r} ${s.r} 0 1 0 ${-2 * s.r} 0Z`
        : '',
    )
    .join('');
};

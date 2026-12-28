// Scale drawings of a support (M9 step 2, ADR-0122): two views per support, drawn from the sizes in the table with the
// same letters. Coordinates are mm in a view's own frame (y up); each view fits its box, so each has its own scale.
// Chrome only: a plate thinner than a line is drawn as a line, and nothing is measured from here.
import type { ReactNode } from 'react';
import { t } from '../app/i18n';
import type { SupportKind } from './sheet';
import styles from './SupportDrawing.module.css';

export interface DrawingProps {
  kind: SupportKind;
  /** Input values in use, mm / count / deg. */
  v: Readonly<Record<string, number>>;
  /** Letter of each lettered input. */
  letters: Readonly<Record<string, string>>;
  /** Input the engineer is on in the size table. */
  active?: string | undefined;
  /** Legs: the section or pipe now. */
  leg?:
    | {
        shape: 'angle' | 'channel' | 'beam' | 'hollow' | 'pipe' | 'own';
        name: string;
        odMm?: number | undefined;
      }
    | undefined;
  label: string;
}

const W = 640;
const H = 350;
type Box = { x: number; y: number; w: number; h: number };
const LEFT: Box = { x: 10, y: 26, w: 360, h: 314 };
const RIGHT: Box = { x: 390, y: 26, w: 240, h: 314 };

/** mm frame → drawing: `(x0, y0)`–`(x1, y1)` in mm fills the box less a margin for the dimensions. */
function view(box: Box, x0: number, y0: number, x1: number, y1: number, m = { l: 34, r: 40, t: 34, b: 44 }) {
  const w = box.w - m.l - m.r;
  const h = box.h - m.t - m.b;
  const s = Math.min(w / Math.max(x1 - x0, 1), h / Math.max(y1 - y0, 1));
  const ox = box.x + m.l + (w - s * (x1 - x0)) / 2 - s * x0;
  const oy = box.y + m.t + (h + s * (y1 - y0)) / 2 + s * y0;
  return {
    s,
    X: (x: number) => ox + s * x,
    Y: (y: number) => oy - s * y,
    /** A thickness in the drawing, never thinner than a line. */
    T: (mm: number) => Math.max(1.6, s * mm),
  };
}
type View = ReturnType<typeof view>;

const n = (v: number): number => Math.round(v * 10) / 10;
const pts = (list: readonly (readonly [number, number])[]): string =>
  list.map(([x, y]) => `${n(x)},${n(y)}`).join(' ');

function Badge({ x, y, letter, on }: { x: number; y: number; letter: string | undefined; on: boolean }) {
  if (!letter) return null;
  return (
    <g className={styles.badge} data-on={on || undefined}>
      <circle cx={n(x)} cy={n(y)} r={9.5} />
      <text x={n(x)} y={n(y)} dy="0.35em">
        {letter}
      </text>
    </g>
  );
}

function Tick({ x, y, a }: { x: number; y: number; a: number }) {
  const at = (d: number, side: number): [number, number] => [
    x + d * Math.cos(a) - side * Math.sin(a),
    y + d * Math.sin(a) + side * Math.cos(a),
  ];
  return <polygon className={styles.arrow} points={pts([[x, y], at(7, 2.4), at(7, -2.4)])} />;
}

export function SupportDrawing({ kind, v, letters, active, leg, label }: DrawingProps) {
  const val = (k: string, d = 0) => (Number.isFinite(v[k]) ? v[k]! : d);

  /** Horizontal dimension at drawing height `y`, with extension lines from `from`. */
  const across = (k: string, x0: number, x1: number, y: number, from: number) => {
    if (!letters[k]) return null;
    const small = Math.abs(x1 - x0) < 44;
    const mid = small ? Math.max(x0, x1) + 24 : (x0 + x1) / 2;
    const end = small ? Math.max(x0, x1) + 14 : 0;
    const dir = Math.sign(y - from) || 1;
    return (
      <g key={k} className={styles.dim}>
        <line x1={n(x0)} y1={n(from + 3 * dir)} x2={n(x0)} y2={n(y + 4 * dir)} />
        <line x1={n(x1)} y1={n(from + 3 * dir)} x2={n(x1)} y2={n(y + 4 * dir)} />
        <line x1={n(x0)} y1={n(y)} x2={n(small ? end : x1)} y2={n(y)} />
        {!small && (
          <>
            <Tick x={Math.min(x0, x1)} y={y} a={0} />
            <Tick x={Math.max(x0, x1)} y={y} a={Math.PI} />
          </>
        )}
        <Badge x={mid} y={y} letter={letters[k]} on={active === k} />
      </g>
    );
  };
  /** Vertical dimension at drawing position `x`, with extension lines from `from`. */
  const upright = (k: string, y0: number, y1: number, x: number, from: number) => {
    if (!letters[k]) return null;
    const small = Math.abs(y1 - y0) < 44;
    const top = Math.min(y0, y1);
    const dir = Math.sign(x - from) || 1;
    return (
      <g key={k} className={styles.dim}>
        <line x1={n(from + 3 * dir)} y1={n(y0)} x2={n(x + 4 * dir)} y2={n(y0)} />
        <line x1={n(from + 3 * dir)} y1={n(y1)} x2={n(x + 4 * dir)} y2={n(y1)} />
        <line x1={n(x)} y1={n(Math.max(y0, y1))} x2={n(x)} y2={n(small ? top - 10 : top)} />
        {!small && (
          <>
            <Tick x={x} y={top} a={Math.PI / 2} />
            <Tick x={x} y={Math.max(y0, y1)} a={-Math.PI / 2} />
          </>
        )}
        <Badge x={x} y={small ? top - 20 : (y0 + y1) / 2} letter={letters[k]} on={active === k} />
      </g>
    );
  };
  /** A letter pointing at a plate. */
  const point = (k: string, x: number, y: number, tx: number, ty: number) =>
    letters[k] ? (
      <g key={k} className={styles.dim}>
        <line x1={n(tx)} y1={n(ty)} x2={n(x)} y2={n(y)} />
        <circle className={styles.dot} cx={n(x)} cy={n(y)} r={2.2} />
        <Badge x={tx} y={ty} letter={letters[k]} on={active === k} />
      </g>
    ) : null;
  const plate = (g: View, x: number, y: number, w: number, h: number, cls = styles.steel) => {
    const pw = g.T(w);
    const ph = g.T(h);
    return (
      <rect
        className={cls}
        x={n(g.X(x + w / 2) - pw / 2)}
        y={n(g.Y(y + h / 2) - ph / 2)}
        width={n(pw)}
        height={n(ph)}
      />
    );
  };
  const title = (box: Box, key: Parameters<typeof t>[0]) => (
    <text className={styles.view} x={box.x + box.w / 2} y={16}>
      {t(key)}
    </text>
  );

  let body: ReactNode;
  if (kind === 'saddle') {
    const D = val('D', 2000);
    const R = D / 2;
    const chord = val('k_chord', 0.866) * D;
    const gap = val('h_gap');
    const tb = val('t_base');
    const shell = val('t_shell', 10);
    const wear = val('t_wear') > 0 ? val('t_wear') : Math.min(Math.max(shell, 8), 18);
    const half = Math.asin(Math.min(1, chord / D));
    const horn = R - Math.sqrt(Math.max(0, R * R - (chord / 2) ** 2));
    const over = half + 0.1;
    const top = Math.max(0.42 * D, horn * 1.15);
    // y = 0 at the bottom of the shell.
    const g = view(LEFT, -Math.max(R * 1.02, chord / 2), -gap - tb, Math.max(R * 1.02, chord / 2), top, {
      l: 16,
      r: 44,
      t: 12,
      b: 42,
    });
    const arcAt = (r: number, a: number): [number, number] => [
      g.X(r * Math.sin(a)),
      g.Y(R - r * Math.cos(a)),
    ];
    const arc = (r: number, a: number) => {
      const [x0, y0] = arcAt(r, -a);
      const [x1, y1] = arcAt(r, a);
      const rr = n(r * g.s);
      return `M${n(x0)} ${n(y0)}A${rr} ${rr} 0 0 0 ${n(x1)} ${n(y1)}`;
    };
    const cut = Math.acos(Math.max(-1, Math.min(1, (R - top) / R)));
    const [hx] = arcAt(R, half);
    const ribs = Math.max(2, Math.round(val('n_ribs', 2)));
    const ribX = Array.from({ length: ribs }, (_, i) => -chord / 2 + (chord * i) / (ribs - 1));
    const base = g.Y(-gap);
    // Side view: the middle of one saddle, web and base plate edge on.
    const ww = val('w_wear');
    const ws = val('w_s');
    const wr = val('w_rib');
    const wide = Math.max(ww, ws, wr);
    const upTo = wear + shell + gap * 0.25;
    const f = view(RIGHT, -wide / 2, -gap - tb, wide / 2, upTo, { l: 40, r: 40, t: 40, b: 42 });
    const web = val('t_p');
    body = (
      <>
        {title(LEFT, 'supportSheet.view.end')}
        <path className={styles.steel} d={`${arc(R, half)}L${n(hx)} ${n(base)}H${n(g.X(-chord / 2))}Z`} />
        {ribX.map((x, i) => {
          const y = R - Math.sqrt(Math.max(0, R * R - x * x));
          const inset = Math.sign(-x) * (i === 0 || i === ribs - 1 ? 1 : 0);
          return (
            <line
              key={i}
              className={styles.rib}
              x1={n(g.X(x) + inset)}
              x2={n(g.X(x) + inset)}
              y1={n(base)}
              y2={n(g.Y(y))}
              strokeWidth={n(g.T(web))}
            />
          );
        })}
        {plate(g, -chord / 2, -gap - tb, chord, tb)}
        <path className={styles.shell} d={arc(R, cut)} strokeWidth={n(g.T(shell))} />
        <path className={styles.wear} d={arc(R + wear / 2, over)} strokeWidth={n(g.T(wear))} />
        <line className={styles.axis} x1={g.X(0)} x2={g.X(0)} y1={g.Y(top)} y2={g.Y(-gap - tb) + 8} />
        {across('length', g.X(-chord / 2), g.X(chord / 2), g.Y(-gap - tb) + 24, g.Y(-gap - tb))}
        <line className={styles.level} x1={g.X(0)} x2={g.X(chord / 2) + 22} y1={g.Y(0)} y2={g.Y(0)} />
        {upright('h_gap', g.Y(0), base, g.X(chord / 2) + 26, g.X(chord / 2))}

        {title(RIGHT, 'supportSheet.view.side')}
        {plate(f, -wr / 2, -gap, wr, gap + 0, styles.back)}
        {plate(f, -web / 2, -gap, web, gap)}
        {plate(f, -ws / 2, -gap - tb, ws, tb)}
        {plate(f, -ww / 2, 0, ww, wear)}
        {plate(f, -wide * 0.62, wear, wide * 1.24, shell, styles.shellBand)}
        {across('w_s', f.X(-ws / 2), f.X(ws / 2), f.Y(-gap - tb) + 24, f.Y(-gap - tb))}
        {across('w_wear', f.X(-ww / 2), f.X(ww / 2), f.Y(wear + shell) - 24, f.Y(wear + shell))}
        {across('w_rib', f.X(-wr / 2), f.X(wr / 2), f.Y(-gap * 0.72), f.Y(-gap * 0.72))}
        {point('t_p', f.X(0), f.Y(-gap * 0.35), f.X(0) - 34, f.Y(-gap * 0.35))}
        {point(
          't_base',
          f.X(ws / 2) - 6,
          f.Y(-gap - tb / 2),
          RIGHT.x + RIGHT.w - 12,
          f.Y(-gap - tb / 2) - 22,
        )}
        {point('t_wear', f.X(ww / 2) - 6, f.Y(wear / 2), RIGHT.x + RIGHT.w - 12, f.Y(wear / 2) + 26)}
      </>
    );
  } else if (kind === 'skirt') {
    const type = Math.round(val('type', 3));
    const out = val('p_out');
    const ring = val('w_ring');
    const tr = val('t_ring');
    const tg = val('t_g');
    const tt = val('t_top');
    const cap = val('l_top');
    const bolt = val('d_bolt');
    const hg = type >= 2 ? val('h_g') + (type < 3 ? tt : 0) : 0;
    const full = tr + hg + (type >= 3 ? tt : 0);
    const up = Math.max(full * 1.45, ring * 0.9);
    const skirt = 10;
    const g = view(LEFT, Math.min(out - ring, -skirt), 0, Math.max(out, ring * 0.3), up, {
      l: 60,
      r: 60,
      t: 14,
      b: 66,
    });
    const boltX = out / 2;
    const over = type === 1 ? tr : full;
    const face = Math.max(cap * 1.7, ring);
    const f = view(RIGHT, -face / 2, 0, face / 2, up, { l: 14, r: 14, t: 40, b: 40 });
    const space = Math.min(cap / 2 - tg, Math.max(bolt * 1.1, cap * 0.28));
    body = (
      <>
        {title(LEFT, 'supportSheet.view.section')}
        {plate(g, -skirt, tr, skirt, up - tr, styles.shellBand)}
        {type >= 2 && plate(g, 0, tr, out, hg, styles.back)}
        {plate(g, out - ring, 0, ring, tr)}
        {type >= 3 && plate(g, 0, tr + hg, out, tt)}
        {plate(g, boltX - bolt / 2, -bolt * 0.8, bolt, over + bolt * 2.3, styles.bolt)}
        {across('w_ring', g.X(out - ring), g.X(out), g.Y(0) + 48, g.Y(0))}
        {across('p_out', g.X(0), g.X(out), g.Y(0) + 22, g.Y(0))}
        {point('t_ring', g.X(out - ring) + 4, g.Y(tr / 2), g.X(out - ring) - 26, g.Y(tr / 2) - 22)}
        {type >= 2 && upright('h_g', g.Y(tr), g.Y(tr + hg), g.X(out) + 30, g.X(out))}
        {type >= 3 && point('t_top', g.X(out) - 5, g.Y(tr + hg + tt / 2), g.X(out) + 14, g.Y(full) - 30)}

        {title(RIGHT, 'supportSheet.view.front')}
        {plate(f, -face / 2, tr, face, up - tr, styles.faint)}
        {plate(f, -face / 2, 0, face, tr)}
        {type >= 2 && plate(f, -space - tg, tr, tg, hg)}
        {type >= 2 && plate(f, space, tr, tg, hg)}
        {type === 3 && plate(f, -cap / 2, tr + hg, cap, tt)}
        {type >= 4 && plate(f, -face / 2, tr + hg, face, tt)}
        {plate(f, -bolt / 2, -bolt * 0.8, bolt, over + bolt * 2.3, styles.bolt)}
        {type === 3 && across('l_top', f.X(-cap / 2), f.X(cap / 2), f.Y(over + bolt * 1.5) - 22, f.Y(full))}
        {type >= 2 &&
          point('t_g', f.X(space + tg / 2), f.Y(tr + hg * 0.4), f.X(space + tg) + 30, f.Y(tr + hg * 0.4))}
        {point('d_bolt', f.X(0), f.Y(-bolt * 0.6), f.X(0) - 40, f.Y(0) + 24)}
      </>
    );
  } else if (kind === 'bracket') {
    const type = Math.round(val('type', 2));
    const D = val('D', 2000);
    const reach = val('l_base');
    const wb = val('w_base');
    const tb = val('t_base');
    const hg = val('h_g');
    const wg = val('w_g');
    const toe = val('h_toe');
    const tt = val('t_top');
    const topW = type >= 3 ? Math.max(val('l_top'), wg) : val('l_top');
    const shell = val('t_shell', 10);
    const padT = val('t_pad') > 0 ? val('t_pad') : shell;
    const pad = type < 3 && val('w_pad') > 0 && (val('t_free') <= 0 || shell < val('t_free'));
    const capped = type >= 2 && topW > 0;
    const g = view(LEFT, -shell * 3, -tb - hg * 0.12, Math.max(reach, topW), hg * 1.12 + (capped ? tt : 0), {
      l: 40,
      r: 76,
      t: 56,
      b: 40,
    });
    const topY = g.Y(hg + (capped ? tt : 0));
    const count = Math.min(24, Math.max(1, Math.round(val('n_lugs', 4))));
    const R = D / 2;
    const all = R + reach;
    const f = view(RIGHT, -all, -all, all, all, { l: 8, r: 26, t: 10, b: 10 });
    const angles = Array.from({ length: count }, (_, i) => (360 * i) / count);
    const w = Math.max(f.T(wb), 5);
    const tg = val('t_g');
    body = (
      <>
        {title(LEFT, 'supportSheet.view.section')}
        {plate(g, -shell, -tb - hg * 0.12, shell, hg * 1.24 + tb + (capped ? tt : 0), styles.shellBand)}
        {pad && plate(g, 0, hg / 2 - val('h_pad') / 2, padT, Math.min(val('h_pad'), hg * 1.2), styles.back)}
        <polygon
          className={styles.steel}
          points={pts([
            [g.X(0), g.Y(0)],
            [g.X(reach), g.Y(0)],
            [g.X(reach), g.Y(Math.min(toe, hg))],
            [g.X(Math.min(wg, reach)), g.Y(hg)],
            [g.X(0), g.Y(hg)],
          ])}
        />
        {plate(g, 0, -tb, reach, tb)}
        {capped && plate(g, 0, hg, topW, tt)}
        {across('l_base', g.X(0), g.X(reach), g.Y(-tb) + 24, g.Y(-tb))}
        {upright('h_g', g.Y(0), g.Y(hg), g.X(reach) + 30, g.X(reach))}
        {across('w_g', g.X(0), g.X(Math.min(wg, reach)), topY - 18, topY)}
        {capped && across('l_top', g.X(0), g.X(topW), topY - 44, topY)}
        {point('t_base', g.X(reach) - 6, g.Y(-tb / 2), g.X(reach) + 44, g.Y(-tb / 2) + 26)}
        {capped && point('t_top', g.X(topW) - 4, g.Y(hg + tt / 2), g.X(topW) + 74, g.Y(hg + tt / 2) + 4)}

        {title(RIGHT, 'supportSheet.view.above')}
        {type >= 3 && <circle className={styles.steel} cx={n(f.X(0))} cy={n(f.Y(0))} r={n(f.s * all)} />}
        {type >= 3 && (
          <circle className={styles.back} cx={n(f.X(0))} cy={n(f.Y(0))} r={n(f.s * (R + topW))} />
        )}
        {angles.map((a) => (
          <g key={a} transform={`rotate(${n(-a)} ${n(f.X(0))} ${n(f.Y(0))})`}>
            {type < 3 && (
              <rect
                className={styles.steel}
                x={n(f.X(R))}
                y={n(f.Y(0) - w / 2)}
                width={n(Math.max(3, f.s * reach))}
                height={n(w)}
              />
            )}
            {[-1, 1].map((side) => (
              <line
                key={side}
                className={styles.rib}
                x1={n(f.X(R))}
                x2={n(f.X(R + reach))}
                y1={n(f.Y(0) + side * w * 0.3)}
                y2={n(f.Y(0) + side * w * 0.3)}
                strokeWidth={n(Math.max(1, f.s * tg))}
              />
            ))}
          </g>
        ))}
        <circle className={styles.plan} cx={n(f.X(0))} cy={n(f.Y(0))} r={n(f.s * R)} />
        {point('t_g', f.X(R + reach * 0.5), f.Y(0) - w * 0.3, f.X(R * 0.72), f.Y(0) - 30)}
        {type < 3 && point('w_base', f.X(R + reach * 0.7), f.Y(0) + w * 0.45, f.X(R * 0.72), f.Y(0) + 30)}
      </>
    );
  } else if (kind === 'girder') {
    const D = val('D', 2000);
    const b = val('b');
    const h = val('h');
    const tr = val('t_r');
    const box = val('web') > 0;
    const tw = val('t_w');
    const g = view(LEFT, -b * 0.15, -tr - h * 0.12, b, h * 1.12 + tr, { l: 40, r: 76, t: 30, b: 42 });
    const R = D / 2;
    const all = R + b;
    const f = view(RIGHT, -all, -all, all, all, { l: 10, r: 10, t: 10, b: 10 });
    const own = Math.round(val('n_g'));
    const count = own > 0 ? own : 4 * Math.ceil((Math.PI * (D + 2 * b)) / (4 * Math.max(val('s_g', 600), 1)));
    body = (
      <>
        {title(LEFT, 'supportSheet.view.section')}
        {plate(g, -10, -tr - h * 0.12, 10, h * 1.24 + 2 * tr, styles.shellBand)}
        {plate(g, 0, 0, box ? b - tw : b, h, styles.back)}
        {plate(g, 0, -tr, b, tr)}
        {plate(g, 0, h, b, tr)}
        {box && plate(g, b - tw, 0, tw, h)}
        {across('b', g.X(0), g.X(b), g.Y(-tr) + 24, g.Y(-tr))}
        {upright('h', g.Y(0), g.Y(h), g.X(b) + 30, g.X(b))}
        {point('t_r', g.X(b) - 8, g.Y(h + tr / 2), g.X(b) + 30, g.Y(h + tr / 2) - 14)}
        {point('t_g', g.X(b * 0.4), g.Y(h * 0.55), g.X(b * 0.4) - 26, g.Y(h * 0.55) - 26)}
        {box && point('t_w', g.X(b - tw / 2), g.Y(h * 0.25), g.X(b) - 34, g.Y(h * 0.25))}
        {title(RIGHT, 'supportSheet.view.above')}
        <circle className={styles.steel} cx={n(f.X(0))} cy={n(f.Y(0))} r={n(f.s * all)} />
        {Array.from({ length: Math.min(count, 120) }, (_, i) => (
          <line
            key={i}
            className={styles.rib}
            x1={n(f.X(R))}
            x2={n(f.X(all))}
            y1={n(f.Y(0))}
            y2={n(f.Y(0))}
            transform={`rotate(${n((360 * i) / count)} ${n(f.X(0))} ${n(f.Y(0))})`}
          />
        ))}
        <circle className={styles.plan} cx={n(f.X(0))} cy={n(f.Y(0))} r={n(f.s * R)} />
      </>
    );
  } else {
    const D = val('D', 2000);
    const L = val('L_leg', 1500);
    const a = val('a_base');
    const tb = val('t_base');
    const R = D / 2;
    const lap = Math.min(L * 0.18, 300);
    const tangent = tb + L - lap;
    const head = Math.min(D / 4, tangent * 0.8);
    const top = tb + L + Math.max(D * 0.12, 120);
    const g = view(LEFT, -R - a / 2, 0, R + a / 2, top, { l: 44, r: 30, t: 12, b: 42 });
    const size = leg?.odMm ?? nominalSize(leg?.name) ?? 100;
    const count = Math.max(1, Math.round(val('n_legs', 4)));
    const wide = Math.max(3, g.s * size);
    // Seen from the front: the two outer legs and, when there are more, one or two between them.
    const at = count <= 2 ? [-1, 1] : count % 2 ? [-1, 0, 1] : [-1, -0.36, 0.36, 1];
    const legX = at.map((k) => k * (R + size / 2));
    const braced = val('bracing') > 0;
    body = (
      <>
        {title(LEFT, 'supportSheet.view.front')}
        <path
          className={styles.vessel}
          d={`M${n(g.X(-R))} ${n(g.Y(top))}V${n(g.Y(tangent))}A${n(R * g.s)} ${n(head * g.s)} 0 0 0 ${n(g.X(R))} ${n(g.Y(tangent))}V${n(g.Y(top))}`}
        />
        {braced &&
          legX.slice(1).map((x, i) => (
            <g key={x} className={styles.brace}>
              <line x1={n(g.X(legX[i]!))} y1={n(g.Y(tb))} x2={n(g.X(x))} y2={n(g.Y(tangent))} />
              <line x1={n(g.X(legX[i]!))} y1={n(g.Y(tangent))} x2={n(g.X(x))} y2={n(g.Y(tb))} />
            </g>
          ))}
        {legX.map((x) => (
          <g key={x}>
            <rect
              className={styles.steel}
              x={n(g.X(x) - wide / 2)}
              y={n(g.Y(tb + L))}
              width={n(wide)}
              height={n(g.s * L)}
            />
            {plate(g, x - a / 2, 0, a, tb)}
          </g>
        ))}
        {upright('L_leg', g.Y(tb), g.Y(tb + L), g.X(legX[0]!) - wide / 2 - 22, g.X(legX[0]!) - wide / 2)}
        {across('a_base', g.X(legX[0]! - a / 2), g.X(legX[0]! + a / 2), g.Y(0) + 24, g.Y(0))}
        {point(
          't_base',
          g.X(legX[legX.length - 1]!) - 2,
          g.Y(tb / 2),
          g.X(legX[legX.length - 1]!) - 40,
          g.Y(0) + 22,
        )}
        {title(RIGHT, 'supportSheet.view.leg')}
        {leg && <LegShape shape={leg.shape} />}
        <text className={styles.name} x={RIGHT.x + RIGHT.w / 2} y={296}>
          {leg?.name}
        </text>
      </>
    );
  }
  return (
    <svg
      className={styles.svg}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      data-testid="support-drawing"
    >
      {body}
    </svg>
  );
}

/** Depth in the name of a section, mm: `ISMC 150` → 150, `W8X35` → 203. Only for the width of the leg on the drawing. */
function nominalSize(name: string | undefined): number | undefined {
  const m = /^([A-Z]+) ?([\d.]+(?:-\d+\/\d+)?)/.exec(name ?? '');
  if (!m) return undefined;
  const whole = parseFloat(m[2]!);
  return /^(W|S|HP|C|MC|L)$/.test(m[1]!) && whole < 60 ? whole * 25.4 : whole;
}

function LegShape({ shape }: { shape: NonNullable<DrawingProps['leg']>['shape'] }) {
  const cx = RIGHT.x + RIGHT.w / 2;
  const cy = 160;
  const d = 70; // half depth on the drawing
  if (shape === 'pipe')
    return (
      <>
        <circle className={styles.steel} cx={cx} cy={cy} r={d} />
        <circle className={styles.hole} cx={cx} cy={cy} r={d - 9} />
      </>
    );
  if (shape === 'hollow')
    return (
      <>
        <rect className={styles.steel} x={cx - d} y={cy - d} width={2 * d} height={2 * d} rx={14} />
        <rect
          className={styles.hole}
          x={cx - d + 9}
          y={cy - d + 9}
          width={2 * d - 18}
          height={2 * d - 18}
          rx={7}
        />
      </>
    );
  const outline: Record<'angle' | 'channel' | 'beam' | 'own', [number, number][]> = {
    angle: [
      [-d, -d],
      [-d + 14, -d],
      [-d + 14, d - 14],
      [d, d - 14],
      [d, d],
      [-d, d],
    ],
    channel: [
      [-34, -d],
      [34, -d],
      [34, -d + 13],
      [-24, -d + 13],
      [-24, d - 13],
      [34, d - 13],
      [34, d],
      [-34, d],
    ],
    beam: [
      [-52, -d],
      [52, -d],
      [52, -d + 13],
      [5, -d + 13],
      [5, d - 13],
      [52, d - 13],
      [52, d],
      [-52, d],
      [-52, d - 13],
      [-5, d - 13],
      [-5, -d + 13],
      [-52, -d + 13],
    ],
    own: [
      [-d, -d],
      [d, -d],
      [d, d],
      [-d, d],
    ],
  };
  return (
    <polygon
      className={shape === 'own' ? styles.unknown : styles.steel}
      points={pts(outline[shape].map(([x, y]) => [cx + x, cy + y] as const))}
    />
  );
}

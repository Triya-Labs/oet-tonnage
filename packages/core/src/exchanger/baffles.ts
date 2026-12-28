// Exchanger baffles (docs/KERNEL.md §6.4, ADR-0060, PRD §9.5): single-segmental, double-segmental,
// no-tubes-in-window (NTIW) and full support plates. A baffle is a disc of the baffle diameter (shell ID − the
// baffle-to-shell clearance) clipped by its cut chords (circle-segment formula), less the tube holes on the plate,
// × thickness. The hole count per plate comes from the tube layout (§6.2): hole centres on the plate side of the
// chord. The builder emits primitives (a solid `volume` for the plate outlines, a negative `plate-circle` for
// the holes); geometry/ weighs them with the material evaluate/ resolves. Lengths mm, areas mm² unless named.
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim, fmtSig } from '../geometry/format';
import type { Equipment, ExchangerBody } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive } from '../model/lines';
import type { BuiltItem } from '../evaluate/builders';
import { DEFAULT_BAFFLES } from './baffle-defaults';
import { exchangerTubeCount, type ExchangerTubeCount, type TubeCountOptions } from './count';

export type BaffleType = ExchangerBody['baffles']['type'];

/** Display names of the baffle types (PRD §9.5). */
export const BAFFLE_TYPE_NAMES: Readonly<Record<BaffleType, string>> = Object.freeze({
  single: 'single-segmental',
  double: 'double-segmental',
  ntiw: 'no-tubes-in-window',
  support: 'support plate',
  helical: 'helical',
  rod: 'rod',
});

export { DEFAULT_BAFFLES } from './baffle-defaults';

/** Line id suffix of the baffle line: `<equipmentId>:baffles`. */
export const BAFFLE_LINE = 'baffles';

/** The baffle line id of an exchanger, e.g. `<eq>:baffles`. */
export function baffleLineId(equipmentId: string): string {
  return `${equipmentId}:${BAFFLE_LINE}`;
}

/** Circle segment area beyond a chord at distance d from the centre of a circle of radius r, mm². */
export function circleSegmentArea(r: number, d: number): number {
  if (d >= r) return 0;
  if (d <= -r) return Math.PI * r * r;
  return r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d);
}

/**
 * Number of baffles (KERNEL §6.4): `baffles.count` when entered; else from `spacing` over the span between the
 * tubesheets, span = `tubes.length` − Σ tubesheet thickness, count = ⌈span / spacing⌉ − 1 (so no space is
 * longer than the spacing; 2900 / 500 = 5.8 → 6 − 1 = 5); neither → `undefined`. Helical baffles: the count is the
 * number of turns, ⌈span / pitch⌉ (2900 / 500 → 6).
 */
export function baffleCount(
  body: ExchangerBody,
): { count: number; source: 'entered' | 'spacing'; note: string } | undefined {
  const b = body.baffles;
  if (b.count !== undefined) return { count: b.count, source: 'entered', note: `${b.count} entered` };
  if (b.spacing === undefined) return undefined;
  const ts = body.tubesheets.reduce((acc, t) => acc + t.thickness, 0);
  const span = body.tubes.length - ts;
  const turns = b.type === 'helical';
  const spaces = Math.ceil(span / b.spacing - 1e-9);
  const count = Math.max(0, turns ? spaces : spaces - 1);
  const spanNote = ts > 0 ? `(${fmtDim(body.tubes.length)} − ${fmtDim(ts)})` : fmtDim(span);
  return {
    count,
    source: 'spacing',
    note: `⌈${spanNote} / ${fmtDim(b.spacing)}⌉${turns ? '' : ' − 1'} = ${count}`,
  };
}

/** Baffle types with a cut: the others leave no window. */
export const hasCut = (type: BaffleType): boolean =>
  type === 'single' || type === 'double' || type === 'ntiw';

/** Inputs of `bafflePlates` (all lengths mm). */
export interface BafflePlatesInput {
  type: BaffleType;
  shellIdMm: number;
  /** Cut as a fraction of the shell ID (single, NTIW: the window; double: each outer window). Not used by `support`. */
  cut: number;
  /** Diametral baffle-to-shell clearance. */
  shellClearanceMm: number;
  /** Baffles in the bundle (each position counts one, a double-segmental wing pair counts one). */
  count: number;
  /** Tube hole centres of the layout (KERNEL §6.2); omitted → the area fraction of the centre-limit circle. */
  holes?: readonly { x: number; y: number }[] | undefined;
  /** Centre limit diameter OTL − OD, for the area fraction. */
  ctlMm: number;
  /** Holes the layout (or formula) placed. */
  holesEstimated: number;
  /** Tube holes the bundle has: the datasheet's (2 × count for U-tubes) or the estimate. */
  holesActual: number;
  /** Helical: axial length of one turn. */
  helixPitchMm?: number | undefined;
  /** Rod: the rod diameter (the lane between two tube rows) and the tube pitch. */
  rod?: { diaMm: number; tubePitchMm: number } | undefined;
  /** `holesActual` is a datasheet count (NTIW: all of it lies in the overlap band). */
  datasheet: boolean;
}

/** One group of identical plate outlines. */
export interface BafflePlateGroup {
  /** `segmental` (single, NTIW), `centre` and `wing` (double), `full` (support), `quadrant` (helical), `ring` (rod). */
  key: 'segmental' | 'centre' | 'wing' | 'full' | 'quadrant' | 'ring';
  /** Outline area of one plate before holes, mm². */
  areaMm2: number;
  /** Plates in the group. */
  plates: number;
  /** Tube holes over all plates of the group. */
  holes: number;
  /** Basis of `areaMm2`, e.g. `π/4·131² − seg(R 65.5, d 34)`. */
  areaNote: string;
  /** Basis of `holes`, e.g. `2 × 12 + 1 × 11`. */
  holesNote: string;
}

export interface BafflePlates {
  /** Baffle diameter = shell ID − clearance. */
  diameterMm: number;
  /** Chord distance from the axis: single/NTIW window chord; double centre-plate chords (±). */
  chordOffsetMm?: number;
  /** Double-segmental: wing-plate chords (±). */
  wingChordOffsetMm?: number;
  groups: BafflePlateGroup[];
  /** Holes over all plates. */
  holesTotal: number;
  /** Helical: angle of the plates to the cross-section, degrees. */
  helixDeg?: number;
  /** Rod: the rods of one baffle. */
  rods?: { diaMm: number; lengthMm: number; note: string };
  /** Non-fatal notes (`exchanger.baffle-overlap`). */
  diagnostics: Diagnostic[];
}

/**
 * Plate outlines and hole counts of a baffle set (KERNEL §6.4, ADR-0060). Baffle radius R = (ID − clearance)/2;
 * a cut c (fraction of ID) puts the window chord at d = ID·(0.5 − c) from the axis; seg(R, d) = R²·acos(d/R) −
 * d·√(R² − d²). Crossflow is vertical (y up, as in the layout), so chords are horizontal:
 * - single: outline πR² − seg(R, d); plates alternate window up (plate y ≤ d) and down (y ≥ −d), the first up:
 *   ⌈n/2⌉ up, ⌊n/2⌋ down.
 * - NTIW: the same outline; tubes only in the band |y| ≤ d, so every plate carries the band's holes (all
 *   datasheet holes when the count is entered).
 * - double: centre plates |y| ≤ d (outline πR² − 2·seg(R, d)), ⌈n/2⌉ of them, alternating with ⌊n/2⌋ wing pairs
 *   |y| ≥ d_w = c·ID (each wing seg(R, d_w)), so the wing window has the outer windows' total height. Wings and
 *   centre overlap while c < 0.25 (else `exchanger.baffle-overlap`, warning).
 * - support: the full disc πR², all holes.
 * - helical: four quarter plates a turn, tilted by β = atan(pitch / (√2·D)) so that neighbours touch at the shell; a
 *   quarter is (πD²/16)/cos β, and one turn has the holes of one full plate (taken square to the plate).
 * - rod: a flat ring of the baffle diameter, and rods in every second lane between the tubes: their length in one
 *   baffle is the baffle circle / (2 × tube pitch). No tube holes.
 * Holes on a plate: layout hole centres on the plate side of its chord (on the chord counts), scaled to the
 * bundle's holes as round(region × holesActual / holesEstimated); without layout holes, round(f × holesActual)
 * with f the centre-limit circle's area fraction in the region. Errors: `exchanger.baffle-cut-invalid` (cut not in
 * (0, 0.5)), `exchanger.baffle-diameter-invalid` (clearance ≥ ID).
 */
export function bafflePlates(
  input: BafflePlatesInput,
): { ok: true; value: BafflePlates } | { ok: false; diagnostic: Diagnostic } {
  const { type, shellIdMm: id, cut, count } = input;
  const dia = id - input.shellClearanceMm;
  if (!(dia > 0))
    return {
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'exchanger.baffle-diameter-invalid',
        message: `Shell ID ${fmtDim(id)} mm − baffle clearance ${fmtDim(input.shellClearanceMm)} mm leaves no baffle.`,
        path: 'body.baffles',
      },
    };
  if (hasCut(type) && !(cut > 0 && cut < 0.5))
    return {
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'exchanger.baffle-cut-invalid',
        message: `A baffle cut must be more than 0 % and less than 50 % of the shell ID (got ${fmtSig(cut * 100)} %).`,
        path: 'body.baffles.cutPct',
      },
    };
  const R = dia / 2;
  const rc = input.ctlMm / 2;
  const disc = Math.PI * R * R;
  const diagnostics: Diagnostic[] = [];
  const Rs = fmtDim(R);

  // Holes in a region: from the layout (scaled to the bundle's holes) or the area fraction of the CTL circle.
  const region = (inside: (y: number) => boolean, fraction: number): number => {
    if (input.holes) {
      const n = input.holes.filter((h) => inside(h.y)).length;
      return input.holesEstimated > 0 ? Math.round((n * input.holesActual) / input.holesEstimated) : 0;
    }
    return Math.round(fraction * input.holesActual);
  };
  const circle = Math.PI * rc * rc;
  const below = (d: number) => (circle > 0 ? 1 - circleSegmentArea(rc, d) / circle : 0);
  const EPS = 1e-9;

  const up = Math.ceil(count / 2);
  const down = Math.floor(count / 2);
  const groups: BafflePlateGroup[] = [];
  let chordOffsetMm: number | undefined;
  let wingChordOffsetMm: number | undefined;
  let helixDeg: number | undefined;
  let rods: BafflePlates['rods'];

  if (type === 'support') {
    groups.push({
      key: 'full',
      areaMm2: disc,
      plates: count,
      holes: count * input.holesActual,
      areaNote: `π/4·${fmtDim(dia)}²`,
      holesNote: `${count} × ${input.holesActual}`,
    });
  } else if (type === 'helical') {
    const pitch = input.helixPitchMm ?? 0;
    const beta = Math.atan(pitch / (Math.SQRT2 * dia));
    helixDeg = (beta * 180) / Math.PI;
    groups.push({
      key: 'quadrant',
      areaMm2: disc / 4 / Math.cos(beta),
      plates: 4 * count,
      holes: count * input.holesActual,
      areaNote: `π/16·${fmtDim(dia)}² / cos ${fmtSig(helixDeg)}°`,
      holesNote: `${count} × ${input.holesActual}`,
    });
  } else if (type === 'rod') {
    const width = Math.max(DEFAULT_BAFFLES.rodRingMinMm, DEFAULT_BAFFLES.rodRingPct * id);
    const inner = Math.max(0, dia - 2 * width);
    groups.push({
      key: 'ring',
      areaMm2: disc - (Math.PI / 4) * inner * inner,
      plates: count,
      holes: 0,
      areaNote: `π/4·(${fmtDim(dia)}² − ${fmtDim(inner)}²)`,
      holesNote: '0',
    });
    const { diaMm = 0, tubePitchMm = 0 } = input.rod ?? {};
    if (diaMm > 0 && tubePitchMm > 0)
      rods = {
        diaMm,
        lengthMm: disc / (2 * tubePitchMm),
        note: `rods Ø${fmtDim(diaMm)} in every second lane, π/4·${fmtDim(dia)}² / (2 × ${fmtDim(tubePitchMm)})`,
      };
  } else if (type === 'single' || type === 'ntiw') {
    const d = id * (0.5 - cut);
    chordOffsetMm = d;
    const area = disc - circleSegmentArea(R, d);
    const areaNote = `π/4·${fmtDim(dia)}² − seg(R ${Rs}, d ${fmtDim(d)})`;
    if (type === 'single') {
      const hu = region((y) => y <= d + EPS, below(d));
      const hd = region((y) => y >= -d - EPS, below(d));
      groups.push({
        key: 'segmental',
        areaMm2: area,
        plates: count,
        holes: up * hu + down * hd,
        areaNote,
        holesNote: down > 0 ? `${up} × ${hu} + ${down} × ${hd}` : `${up} × ${hu}`,
      });
    } else {
      const band = input.datasheet
        ? input.holesActual
        : region((y) => Math.abs(y) <= d + EPS, circle > 0 ? 1 - (2 * circleSegmentArea(rc, d)) / circle : 0);
      groups.push({
        key: 'segmental',
        areaMm2: area,
        plates: count,
        holes: count * band,
        areaNote,
        holesNote: `${count} × ${band}`,
      });
    }
  } else {
    const dc = id * (0.5 - cut);
    const dw = id * cut;
    chordOffsetMm = dc;
    wingChordOffsetMm = dw;
    if (dw >= dc)
      diagnostics.push({
        severity: 'warning',
        code: 'exchanger.baffle-overlap',
        message: `Double-segmental cut ${fmtSig(cut * 100)} % ≥ 25 %: the wing plates (|y| ≥ ${fmtDim(dw)} mm) do not overlap the centre plates (|y| ≤ ${fmtDim(dc)} mm).`,
        path: 'body.baffles.cutPct',
      });
    const share = (a: number) => (circle > 0 ? a / circle : 0);
    const hc = region((y) => Math.abs(y) <= dc + EPS, 1 - share(2 * circleSegmentArea(rc, dc)));
    const hw = region((y) => Math.abs(y) >= dw - EPS, share(2 * circleSegmentArea(rc, dw)));
    groups.push({
      key: 'centre',
      areaMm2: disc - 2 * circleSegmentArea(R, dc),
      plates: up,
      holes: up * hc,
      areaNote: `π/4·${fmtDim(dia)}² − 2·seg(R ${Rs}, d ${fmtDim(dc)})`,
      holesNote: `${up} × ${hc}`,
    });
    if (down > 0)
      groups.push({
        key: 'wing',
        areaMm2: circleSegmentArea(R, dw),
        plates: 2 * down,
        holes: down * hw,
        areaNote: `seg(R ${Rs}, d ${fmtDim(dw)})`,
        holesNote: `${down} pairs × ${hw}`,
      });
  }
  return {
    ok: true,
    value: {
      diameterMm: dia,
      ...(chordOffsetMm === undefined ? {} : { chordOffsetMm }),
      ...(wingChordOffsetMm === undefined ? {} : { wingChordOffsetMm }),
      groups,
      holesTotal: groups.reduce((acc, g) => acc + g.holes, 0),
      ...(helixDeg === undefined ? {} : { helixDeg }),
      ...(rods === undefined ? {} : { rods }),
      diagnostics,
    },
  };
}

/** Baffle settings not (yet) on the persisted body; omitted → `DEFAULT_BAFFLES`. Lengths mm. */
export interface BaffleOptions {
  shellClearanceMm?: number;
  holeClearanceMm?: number;
  /** Options of the tube count the hole counts come from. */
  tubeCount?: TubeCountOptions;
  /** A tube count already computed for this body (the body builder computes it once). */
  tubes?: ExchangerTubeCount;
}

export interface ExchangerBaffles {
  type: BaffleType;
  count: number;
  countSource: 'entered' | 'spacing';
  /** Cut used (fraction of shell ID); `undefined` for support plates. */
  cut?: number;
  shellIdMm: number;
  /** Tube hole diameter = tube OD + hole clearance. */
  holeDiaMm: number;
  /** Plates; `holes` all 0 when the tube count failed (`exchanger.baffle-holes-missing`). */
  plates: BafflePlates;
  /** Basis, e.g. `9 single-segmental baffles (9 entered), cut 25 % of ID 1000, Ø995, holes Ø19.85`. */
  note: string;
  diagnostics: Diagnostic[];
}

function shellId(body: ExchangerBody): number | undefined {
  const shell = body.elements.find((e) => e.type === 'shell');
  if (!shell) return undefined;
  return shell.diameterBasis === 'OD' ? shell.diameter - 2 * shell.thickness : shell.diameter;
}

/**
 * Baffle set of an exchanger body (KERNEL §6.4, ADR-0060): count (`baffleCount`), cut (`cutPct`, else
 * `DEFAULT_BAFFLES.cutPct` / `doubleCutPct` with info `exchanger.baffle-cut-default`), the first shell's ID, and
 * the tube holes of `exchangerTubeCount` (layout hole centres, or the area fraction when the formula was used)
 * → `bafflePlates`. `undefined` value when there is nothing to weigh (count 0). Diagnostics: no count and no
 * spacing → `exchanger.baffle-count-missing` (warning, no baffles); no shell → `exchanger.shell-missing`
 * (error); the tube count failing → the plates are weighed without holes and `exchanger.baffle-holes-missing`
 * (warning) carries its reason; `bafflePlates`' own. Lengths mm.
 */
export function exchangerBaffles(
  datasets: DatasetResolver,
  body: ExchangerBody,
  options: BaffleOptions = {},
): { ok: true; value: ExchangerBaffles | undefined } | { ok: false; diagnostic: Diagnostic } {
  const b = body.baffles;
  const counted = baffleCount(body);
  if (!counted)
    return {
      ok: false,
      diagnostic: {
        severity: 'warning',
        code: 'exchanger.baffle-count-missing',
        message: 'Baffles need a count or a spacing; none is entered, so baffles are not weighed.',
        path: 'body.baffles.count',
      },
    };
  if (counted.count === 0) return { ok: true, value: undefined };
  const id = shellId(body);
  if (id === undefined)
    return {
      ok: false,
      diagnostic: {
        severity: 'error',
        code: 'exchanger.shell-missing',
        message: 'Baffles need a shell element for their diameter.',
        path: 'body.elements',
      },
    };
  const diagnostics: Diagnostic[] = [];
  let cut = b.cutPct;
  if (!hasCut(b.type)) cut = undefined;
  else if (cut === undefined) {
    cut = b.type === 'double' ? DEFAULT_BAFFLES.doubleCutPct : DEFAULT_BAFFLES.cutPct;
    diagnostics.push({
      severity: 'info',
      code: 'exchanger.baffle-cut-default',
      message: `No baffle cut entered; ${fmtSig(cut * 100)} % of the shell ID is used.`,
      path: 'body.baffles.cutPct',
    });
  }

  const tc = options.tubes
    ? { ok: true as const, value: options.tubes }
    : exchangerTubeCount(datasets, body, options.tubeCount);
  const holeDiaMm = body.tubes.od + (options.holeClearanceMm ?? DEFAULT_BAFFLES.holeClearanceMm);
  let holesInput: Pick<BafflePlatesInput, 'holes' | 'ctlMm' | 'holesEstimated' | 'holesActual' | 'datasheet'>;
  if (tc.ok) {
    const t = tc.value;
    const holesActual =
      t.source === 'datasheet' ? (body.tubes.uTube ? 2 * t.count : t.count) : t.holesEstimated;
    holesInput = {
      ...(t.layout ? { holes: t.layout.holes } : {}),
      ctlMm: t.otl.otlMm - body.tubes.od,
      holesEstimated: t.holesEstimated,
      holesActual,
      datasheet: t.source === 'datasheet',
    };
    if (!t.layout)
      diagnostics.push({
        severity: 'info',
        code: 'exchanger.baffle-holes-area',
        message: 'Holes per baffle are from the area share of the tube field (no drawn layout).',
        path: 'body.baffles',
      });
  } else {
    holesInput = { ctlMm: 0, holesEstimated: 0, holesActual: 0, datasheet: false };
    diagnostics.push({
      severity: 'warning',
      code: 'exchanger.baffle-holes-missing',
      message: `Baffles are weighed without tube holes: ${tc.diagnostic.message}`,
      path: tc.diagnostic.path ?? 'body.tubes',
    });
  }

  const spanMm = body.tubes.length - body.tubesheets.reduce((acc, t) => acc + t.thickness, 0);
  if (b.type === 'rod' && (body.tubes.layoutDeg === 30 || body.tubes.layoutDeg === 60))
    diagnostics.push({
      severity: 'info',
      code: 'exchanger.rod-baffle-layout',
      message: 'Rod baffles need straight lanes between the tubes: use a 90° or 45° layout.',
      path: 'body.tubes.layoutDeg',
    });
  const p = bafflePlates({
    type: b.type,
    shellIdMm: id,
    cut: cut ?? 0,
    shellClearanceMm: options.shellClearanceMm ?? DEFAULT_BAFFLES.shellClearanceMm,
    count: counted.count,
    helixPitchMm: b.spacing ?? spanMm / counted.count,
    rod: { diaMm: body.tubes.pitch - body.tubes.od, tubePitchMm: body.tubes.pitch },
    ...holesInput,
  });
  if (!p.ok) return p;
  diagnostics.push(...p.value.diagnostics);
  const what =
    b.type === 'helical'
      ? `${counted.count} ${counted.count === 1 ? 'turn' : 'turns'} of helical baffles, 4 plates a turn`
      : `${counted.count} ${BAFFLE_TYPE_NAMES[b.type]} ${counted.count === 1 ? 'baffle' : 'baffles'}`;
  const cutNote = !hasCut(b.type) ? '' : `, cut ${fmtSig((cut ?? 0) * 100)} % of ID ${fmtDim(id)}`;
  return {
    ok: true,
    value: {
      type: b.type,
      count: counted.count,
      countSource: counted.source,
      ...(cut === undefined ? {} : { cut }),
      shellIdMm: id,
      holeDiaMm,
      plates: p.value,
      note:
        `${what} (${counted.note})${cutNote}, Ø${fmtDim(p.value.diameterMm)} ` +
        `(ID − ${fmtDim(id - p.value.diameterMm)})${b.type === 'rod' ? '' : `, holes Ø${fmtDim(holeDiaMm)}`}`,
      diagnostics,
    },
  };
}

const MM2_TO_M2 = 1e-6;

/**
 * The baffle line of an exchanger (KERNEL §6.4, ADR-0060): `<eq>:baffles`, source `elements`, category
 * `welded-internal`, shell side, in `baffles.materialSpecId` (else the plate form default). Primitives: per plate
 * group a solid `volume` (`:plates`, `:centre`, `:wings`; volumeM3 = outline area × t, areaM2 = outline area,
 * qty = plates, form `plate`) and one `plate-circle(hole Ø, t)` at qty −holesTotal (`:holes`). Diagnostics of
 * `exchangerBaffles` carry the equipment as `sourceId`.
 */
export function baffleItems(
  ctx: { equipment: Equipment; datasets: DatasetResolver },
  options: BaffleOptions = {},
): { items: BuiltItem[]; diagnostics: Diagnostic[]; baffles?: ExchangerBaffles } {
  const { equipment, datasets } = ctx;
  const body = equipment.body;
  if (body.kind !== 'exchanger') return { items: [], diagnostics: [] };
  const eq = equipment.id;
  const r = exchangerBaffles(datasets, body, options);
  if (!r.ok) return { items: [], diagnostics: [{ ...r.diagnostic, sourceId: eq }] };
  if (!r.value) return { items: [], diagnostics: [] };
  const v = r.value;
  const diagnostics = v.diagnostics.map((d) => ({ ...d, sourceId: eq }));
  const t = body.baffles.thickness;
  const id = baffleLineId(eq);
  const spec =
    body.baffles.materialSpecId === undefined ? {} : { materialSpecId: body.baffles.materialSpecId };
  const suffix = {
    segmental: 'plates',
    full: 'plates',
    centre: 'centre',
    wing: 'wings',
    quadrant: 'plates',
    ring: 'rings',
  } as const;
  const label = {
    segmental: 'baffle',
    full: 'support plate',
    centre: 'centre plate',
    wing: 'wing plate',
    quadrant: 'quarter plate',
    ring: 'rod baffle ring',
  } as const;
  const primitives: Primitive[] = v.plates.groups.map((g) => ({
    id: `${id}:${suffix[g.key]}`,
    kind: 'volume',
    params: { volumeM3: g.areaMm2 * t * 1e-9, areaM2: g.areaMm2 * MM2_TO_M2 },
    qty: g.plates,
    form: 'plate',
    ...spec,
    note: `${label[g.key]} A = ${g.areaNote} = ${fmtSig(g.areaMm2 * MM2_TO_M2)} m² × t ${fmtDim(t)}`,
  }));
  if (v.plates.rods)
    primitives.push({
      id: `${id}:rods`,
      kind: 'bar',
      params: { shape: 'round', d: v.plates.rods.diaMm, L: v.plates.rods.lengthMm },
      qty: v.count,
      form: 'plate',
      ...spec,
      note: v.plates.rods.note,
    });
  if (v.plates.holesTotal > 0)
    primitives.push({
      id: `${id}:holes`,
      kind: 'plate-circle',
      params: { d: v.holeDiaMm, t },
      qty: -v.plates.holesTotal,
      form: 'plate',
      ...spec,
      note: `tube holes ${v.plates.groups.map((g) => g.holesNote).join(' + ')}`,
    });
  const line: LineItem = {
    id,
    source: 'elements',
    sourceId: eq,
    label:
      v.type === 'helical'
        ? `Helical baffles, ${v.count} ${v.count === 1 ? 'turn' : 'turns'}`
        : `Baffles × ${v.count} (${BAFFLE_TYPE_NAMES[v.type]})`,
    category: 'welded-internal',
    primitives,
    flags: {},
  };
  return { items: [{ line }], diagnostics, baffles: v };
}

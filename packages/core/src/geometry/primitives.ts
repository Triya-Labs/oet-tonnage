// Evaluates one primitive (KERNEL §1) to its finished mass, area, solid volume, length and basis string.
// Inputs are resolved numbers: expressions are evaluated by `parts/` and dataset rows are looked up by
// `datasets/` (through the resolver callbacks) before this runs. Bad data becomes Diagnostics, never throws.
import type { Diagnostic, ParamValue, Primitive, PrimitiveKind, Provenance } from '../model/lines';
import { fmtDim, fmtSig } from './format';
import { HEAD_TYPES, headGeometry, type HeadType } from './heads';
import {
  coneSlantMm,
  cutCircleAreaMm2,
  helicoidTurnAreaMm2,
  helixLengthMm,
  pipeKgPerM,
  polygonAreaMm2,
  polygonPerimeterMm,
  revolveSolidVolumeMm3,
  revolveSurfaceAreaMm2,
  sphereChordHeightMm,
  type Point,
} from './formulas';

/** A pipe dataset row as resolved by `datasets/`: outside diameter and wall, mm. */
export interface PipeRow {
  od: number;
  wall: number;
  provenance?: Provenance | undefined;
}

/** A section dataset row as resolved by `datasets/`: mass per metre, kg/m. */
export interface SectionRow {
  kgPerM: number;
  provenance?: Provenance | undefined;
}

/** What a primitive needs from outside its params. All optional; a missing one is a Diagnostic when needed. */
export interface GeometryContext {
  /** Density of the primitive's resolved material, kg/m³ (`materials/`). Not used by rate kinds. */
  densityKgM3?: number | undefined;
  /** Material spec shown in the basis string, e.g. `SA-516-70`. */
  specLabel?: string | undefined;
  /** Pipe row for `pipe` and for a `torus` given by nps/schedule; `undefined` when the row does not exist. */
  resolvePipe?: ((nps: number | string, schedule: string) => PipeRow | undefined) | undefined;
  /** Section row for `section`; `undefined` when the designation does not exist. */
  resolveSection?: ((designation: string) => SectionRow | undefined) | undefined;
}

/**
 * One evaluated primitive. `unitKg` is the mass of one; `finishedKg`, `areaM2`, `solidVolumeM3` and `lengthM`
 * are per-unit values × `qty`, so they are negative for a hole. A primitive that cannot be evaluated has
 * error diagnostics and zero mass.
 */
export interface PrimitiveGeometry {
  primitiveId: string;
  kind: PrimitiveKind;
  qty: number;
  /** Mass of one, kg. */
  unitKg: number;
  /** `unitKg × qty`, kg (signed). */
  finishedKg: number;
  /** Area the mass is computed from (plate area, mid-surface area, rate area), m² × qty. */
  areaM2?: number;
  /** Material volume (mass / ρ for density kinds), m³ × qty. */
  solidVolumeM3?: number;
  /** Developed length (pipe, tube, section, coil, extrusion), m × qty. */
  lengthM?: number;
  /** Mass per metre used, kg/m (not × qty). */
  kgPerM?: number;
  /** Ordered (procurement) mass, kg × qty: solid `volume` with `orderedVolumeM3` (head blanks, KERNEL §2.1). */
  orderedKg?: number;
  /** One-line, calculator-checkable statement (KERNEL §11). */
  basis: string;
  /** Dataset rows the value came from (pipe, section). */
  provenance: Provenance[];
  diagnostics: Diagnostic[];
}

/** Per-unit measures computed by a kind; `desc` is the basis text before the material and mass. */
interface Unit {
  kg: number;
  areaM2?: number;
  solidVolumeM3?: number;
  lengthM?: number;
  kgPerM?: number;
  /** Ordered material volume of one, m³ (× ρ = ordered kg). */
  orderedVolumeM3?: number;
  desc: string;
  /** Whether `desc` is followed by `, <spec>, ρ <ρ>` (density kinds). */
  usesDensity: boolean;
  /** `fixed` prints no `→ kg` (its description already is the mass). */
  bareMass?: boolean;
  /** Text after the material, before the mass (e.g. `22.2 kg/m`). */
  tail?: string;
  provenance?: Provenance | undefined;
}

const MM2_TO_M2 = 1e-6;
const MM3_TO_M3 = 1e-9;

/** Reads params, collecting diagnostics instead of stopping at the first problem. */
class Params {
  readonly diagnostics: Diagnostic[] = [];

  constructor(private readonly p: Primitive) {}

  has(name: string): boolean {
    return this.p.params[name] !== undefined;
  }

  fail(code: string, name: string | undefined, message: string): void {
    this.diagnostics.push({
      severity: 'error',
      code,
      message: `${kindName(this.p.kind)}: ${message}`,
      sourceId: this.p.id,
      ...(name === undefined ? {} : { path: name === 'qty' ? 'qty' : `params.${name}` }),
    });
  }

  /** A numeric param. `min0` (default) rejects negatives. Returns `undefined` after reporting a problem. */
  num(name: string, opts: { optional?: boolean; min0?: boolean } = {}): number | undefined {
    const v: ParamValue | undefined = this.p.params[name];
    if (v === undefined) {
      if (!opts.optional) this.fail('geometry.param-missing', name, `parameter ${name} is missing.`);
      return undefined;
    }
    if (typeof v === 'string') {
      this.fail(
        'geometry.param-unresolved',
        name,
        `parameter ${name} is the expression "${v}", not a number.`,
      );
      return undefined;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.fail('geometry.param-invalid', name, `parameter ${name} must be a finite number.`);
      return undefined;
    }
    if (opts.min0 !== false && v < 0) {
      this.fail('geometry.param-negative', name, `parameter ${name} must not be negative (got ${v}).`);
      return undefined;
    }
    return v;
  }

  /** A text label param (basis, schedule, designation, nps); numbers are accepted and kept as given. */
  label(name: string, opts: { optional?: boolean } = {}): string | number | undefined {
    const v = this.p.params[name];
    if (v === undefined) {
      if (!opts.optional) this.fail('geometry.param-missing', name, `parameter ${name} is missing.`);
      return undefined;
    }
    if (Array.isArray(v) || (typeof v === 'number' && !Number.isFinite(v))) {
      this.fail('geometry.param-invalid', name, `parameter ${name} must be a label.`);
      return undefined;
    }
    return v as string | number;
  }

  /** A point list of resolved numbers with at least `minPoints` points. */
  points(name: string, minPoints: number, what: string): Point[] | undefined {
    const v = this.p.params[name];
    if (v === undefined) {
      this.fail('geometry.param-missing', name, `parameter ${name} is missing.`);
      return undefined;
    }
    if (!Array.isArray(v)) {
      this.fail('geometry.param-invalid', name, `parameter ${name} must be a list of points.`);
      return undefined;
    }
    const out: Point[] = [];
    for (const pt of v) {
      const [a, b] = pt;
      if (typeof a === 'string' || typeof b === 'string') {
        this.fail('geometry.param-unresolved', name, `parameter ${name} has an unresolved expression point.`);
        return undefined;
      }
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        this.fail('geometry.param-invalid', name, `parameter ${name} has a non-finite point.`);
        return undefined;
      }
      out.push([a, b]);
    }
    if (out.length < minPoints) {
      this.fail('geometry.invalid', name, `${what} needs at least ${minPoints} points (got ${out.length}).`);
      return undefined;
    }
    return out;
  }

  get ok(): boolean {
    return this.diagnostics.length === 0;
  }
}

type KindFn = (r: Params, ctx: GeometryContext, rho: () => number | undefined) => Unit | undefined;

/** Plate-like kinds: mass = A·t·ρ. */
function plate(areaMm2: number, t: number, rho: number, desc: string): Unit {
  const areaM2 = areaMm2 * MM2_TO_M2;
  const solidVolumeM3 = areaM2 * (t / 1000);
  return { kg: solidVolumeM3 * rho, areaM2, solidVolumeM3, desc, usesDensity: true };
}

/** Reads `basis` (ID | OD, default ID) for cylinders and cones. */
function readBasis(r: Params): 'ID' | 'OD' | undefined {
  const b = r.label('basis', { optional: true });
  if (b === undefined) return 'ID';
  if (b === 'ID' || b === 'OD') return b;
  r.fail('geometry.param-invalid', 'basis', `basis must be "ID" or "OD" (got "${b}").`);
  return undefined;
}

/** `sweepDeg`: the part of a full turn, degrees in (0, 360]; 360 when absent. */
function readSweep(r: Params): number {
  const sweep = r.num('sweepDeg', { optional: true });
  if (sweep !== undefined && !(sweep > 0 && sweep <= 360))
    r.fail('geometry.param-invalid', 'sweepDeg', `sweepDeg must be in (0, 360] (got ${sweep}).`);
  return sweep ?? 360;
}

const sweepText = (sweep: number): string => (sweep === 360 ? '' : `, ${fmtDim(sweep)}°`);

/** Cross-sections of a `bar` (KERNEL §1). */
export const BAR_SHAPES = ['round', 'flat', 'square', 'tee', 'box'] as const;
export type BarShape = (typeof BAR_SHAPES)[number];

/** Pipe row lookup with validation; the diagnostic path is `params.nps`. */
function lookupPipe(
  r: Params,
  ctx: GeometryContext,
): { row: PipeRow; nps: number | string; sch: string } | undefined {
  const nps = r.label('nps');
  const schRaw = r.label('schedule');
  if (nps === undefined || schRaw === undefined) return undefined;
  const sch = String(schRaw);
  let row: PipeRow | undefined;
  try {
    row = ctx.resolvePipe?.(nps, sch);
  } catch {
    row = undefined;
  }
  if (!row) {
    r.fail('geometry.dataset-missing', 'nps', `the pipe table has no NPS ${nps} SCH ${sch}.`);
    return undefined;
  }
  if (!(row.od > 0) || !(row.wall > 0) || row.wall > row.od / 2) {
    r.fail(
      'geometry.invalid',
      'nps',
      `pipe row NPS ${nps} SCH ${sch} has impossible OD ${row.od} / wall ${row.wall}.`,
    );
    return undefined;
  }
  return { row, nps, sch };
}

/** Param of a `head` primitive behind a path of `headGeometry`'s diagnostics. */
const HEAD_PARAM: Record<string, string> = {
  thickness: 't',
  diameter: 'd',
  straightFlange: 'sf',
  crownRadius: 'Rc',
  knuckleRadius: 'rk',
};

/** The kinds whose name is not a word a reader knows, as shown on a screen (ADR-0146). */
const KIND_NAMES: Partial<Record<PrimitiveKind, string>> = {
  'plate-rect': 'plate',
  'plate-circle': 'round plate',
  'plate-polygon': 'plate',
  annulus: 'ring',
  'sphere-zone': 'dished plate',
  helicoid: 'spiral plate',
  area: 'weight by area',
  volume: 'weight by volume',
  fixed: 'weight',
};
/** The name of a kind in words: `plate-rect` → `plate`. */
export const kindName = (kind: string): string => KIND_NAMES[kind as PrimitiveKind] ?? kind;

const KINDS: Record<PrimitiveKind, KindFn> = {
  'plate-rect': (r, _ctx, rho) => {
    const w = r.num('w');
    const h = r.num('h');
    const t = r.num('t');
    const d = rho();
    if (w === undefined || h === undefined || t === undefined || d === undefined) return undefined;
    return plate(w * h, t, d, `plate-rect ${fmtDim(w)} × ${fmtDim(h)} × t ${fmtDim(t)} mm`);
  },

  'plate-circle': (r, _ctx, rho) => {
    const dia = r.num('d');
    const t = r.num('t');
    const cut = r.num('cut', { optional: true });
    if (cut !== undefined && dia !== undefined && cut > dia)
      r.fail('geometry.invalid', 'cut', `the cut ${cut} is larger than the diameter ${dia}.`);
    const d = rho();
    if (!r.ok || dia === undefined || t === undefined || d === undefined) return undefined;
    if (cut !== undefined && cut > 0)
      return plate(
        cutCircleAreaMm2(dia, cut),
        t,
        d,
        `plate-circle Ø${fmtDim(dia)}, segment ${fmtDim(cut)} high cut off × t ${fmtDim(t)} mm`,
      );
    return plate((Math.PI / 4) * dia * dia, t, d, `plate-circle Ø${fmtDim(dia)} × t ${fmtDim(t)} mm`);
  },

  'plate-polygon': (r, _ctx, rho) => {
    const pts = r.points('points', 3, 'a polygon');
    const t = r.num('t');
    const d = rho();
    if (!pts || t === undefined || d === undefined) return undefined;
    const a = polygonAreaMm2(pts);
    return plate(
      a,
      t,
      d,
      `plate-polygon ${pts.length} pts, A ${fmtSig(a * MM2_TO_M2)} m² × t ${fmtDim(t)} mm`,
    );
  },

  annulus: (r, _ctx, rho) => {
    const od = r.num('od');
    const id = r.num('id');
    const t = r.num('t');
    if (od !== undefined && id !== undefined && id > od)
      r.fail('geometry.invalid', 'id', `id ${id} is larger than od ${od}.`);
    const sweep = readSweep(r);
    const d = rho();
    if (!r.ok || od === undefined || id === undefined || t === undefined || d === undefined) return undefined;
    return plate(
      ((Math.PI / 4) * (od * od - id * id) * sweep) / 360,
      t,
      d,
      `annulus Ø${fmtDim(od)}/Ø${fmtDim(id)}${sweepText(sweep)} × t ${fmtDim(t)} mm`,
    );
  },

  cylinder: (r, _ctx, rho) => {
    const radius = r.has('d') ? undefined : r.num('r', { optional: true });
    const dia = radius === undefined ? r.num('d') : 2 * radius;
    const sweep = readSweep(r);
    const basis = readBasis(r);
    const L = r.num('L');
    const t = r.num('t');
    const d = rho();
    if (dia === undefined || basis === undefined || L === undefined || t === undefined) return undefined;
    const dm = basis === 'ID' ? dia + t : dia - t;
    if (dm <= 0) r.fail('geometry.invalid', 't', `thickness ${t} leaves no wall inside OD ${dia}.`);
    if (!r.ok || d === undefined) return undefined;
    return plate(
      (Math.PI * dm * L * sweep) / 360,
      t,
      d,
      `cylinder Ø${fmtDim(dia)} ${basis}${sweepText(sweep)} × ${fmtDim(L)} L × t ${fmtDim(t)} mm (Dm ${fmtDim(dm)})`,
    );
  },

  cone: (r, _ctx, rho) => {
    const d1 = r.num('d1');
    const d2 = r.num('d2');
    let h = r.num('h', { optional: true });
    let angleNote = '';
    if (h === undefined && !r.has('h')) {
      const alpha = r.num('halfAngle', { optional: true });
      if (!r.has('halfAngle')) {
        r.fail('geometry.param-missing', 'h', 'needs h or halfAngle.');
      } else if (alpha !== undefined) {
        if (!(alpha > 0 && alpha < 90)) {
          r.fail(
            'geometry.param-invalid',
            'halfAngle',
            `halfAngle must be between 0° and 90° (got ${alpha}).`,
          );
        } else if (d1 !== undefined && d2 !== undefined) {
          if (d1 === d2)
            r.fail('geometry.invalid', 'halfAngle', 'halfAngle cannot set the height when d1 = d2.');
          else {
            h = Math.abs(d1 - d2) / 2 / Math.tan((alpha * Math.PI) / 180);
            angleNote = `α ${fmtDim(alpha)}°, `;
          }
        }
      }
    }
    const t = r.num('t');
    const basis = readBasis(r);
    const d = rho();
    if (d1 === undefined || d2 === undefined || h === undefined || t === undefined || basis === undefined)
      return undefined;
    const s = coneSlantMm(d1, d2, h);
    const dm = (d1 + d2) / 2 + (basis === 'ID' ? t : -t);
    if (dm <= 0) r.fail('geometry.invalid', 't', `thickness ${t} leaves no wall inside the OD.`);
    if (!r.ok || d === undefined) return undefined;
    return plate(
      Math.PI * dm * s,
      t,
      d,
      `cone Ø${fmtDim(d1)}/Ø${fmtDim(d2)} ${basis} × ${angleNote}h ${fmtDim(h)} × t ${fmtDim(t)} mm ` +
        `(s ${fmtDim(s)}, Dm ${fmtDim(dm)})`,
    );
  },

  'sphere-zone': (r, _ctx, rho) => {
    const R = r.num('R');
    let h: number | undefined;
    if (r.has('z_top') || r.has('z_bot')) {
      const zt = r.num('z_top', { min0: false });
      const zb = r.num('z_bot', { min0: false });
      if (R !== undefined && zt !== undefined && zb !== undefined) {
        if (Math.abs(zt) > R) r.fail('geometry.invalid', 'z_top', `z_top ${zt} is outside ±R (${R}).`);
        if (Math.abs(zb) > R) r.fail('geometry.invalid', 'z_bot', `z_bot ${zb} is outside ±R (${R}).`);
        h = Math.abs(zt - zb);
      }
    } else {
      const dt = r.num('d_top');
      const db = r.num('d_bot');
      if (R !== undefined && dt !== undefined && db !== undefined) {
        if (dt > 2 * R)
          r.fail('geometry.invalid', 'd_top', `chord d_top ${dt} exceeds the diameter 2R (${2 * R}).`);
        if (db > 2 * R)
          r.fail('geometry.invalid', 'd_bot', `chord d_bot ${db} exceeds the diameter 2R (${2 * R}).`);
        h = Math.abs(sphereChordHeightMm(R, dt) - sphereChordHeightMm(R, db));
      }
    }
    const t = r.num('t');
    const d = rho();
    if (!r.ok || R === undefined || h === undefined || t === undefined || d === undefined) return undefined;
    return plate(2 * Math.PI * R * h, t, d, `sphere-zone R ${fmtDim(R)}, h ${fmtDim(h)} × t ${fmtDim(t)} mm`);
  },

  torus: (r, ctx, rho) => {
    // A bend is a part of one flat turn: centreline radius and angle in place of Dm, pitch and turns (ADR-0130).
    const bend = r.has('bendR');
    const bendR = bend ? r.num('bendR') : undefined;
    const angle = bend ? r.num('angleDeg') : undefined;
    const dm = bend ? (bendR === undefined ? undefined : 2 * bendR) : r.num('Dm');
    const p = bend ? 0 : r.num('pitch');
    let n: number | undefined;
    if (bend) n = angle === undefined ? undefined : angle / 360;
    else if (r.has('turns')) n = r.num('turns');
    else if (r.has('H')) {
      const H = r.num('H');
      if (H !== undefined && p !== undefined) {
        if (p === 0) r.fail('geometry.invalid', 'pitch', 'pitch must be > 0 to derive turns from H.');
        else n = H / p;
      }
    } else r.fail('geometry.param-missing', 'turns', 'needs turns or H.');

    const half = r.num('halfPipe', { optional: true });
    if (half !== undefined && half !== 0 && half !== 1)
      r.fail('geometry.param-invalid', 'halfPipe', `halfPipe must be 0 or 1 (got ${half}).`);
    const factor = half === 1 ? 0.5 : 1;

    // Mass per metre: given, or the pipe formula from od/wall or a pipe dataset row (half-pipe = 0.5 ×).
    const halfLabel = factor === 0.5 ? 'half-pipe ' : '';
    let kgPerM: number | undefined;
    let spec = '';
    let usesDensity = false;
    let provenance: Provenance | undefined;
    if (r.has('kgPerM')) {
      kgPerM = r.num('kgPerM');
    } else if (r.has('od') || r.has('wall')) {
      const od = r.num('od');
      const wall = r.num('wall');
      if (od !== undefined && wall !== undefined && wall > od / 2)
        r.fail('geometry.invalid', 'wall', `wall ${wall} exceeds half the OD ${od}.`);
      usesDensity = true;
      const d = rho();
      if (r.ok && od !== undefined && wall !== undefined && d !== undefined) {
        kgPerM = factor * pipeKgPerM(od, wall, d);
        spec = `, ${halfLabel}${fmtDim(od)} × ${fmtDim(wall)}`;
      }
    } else if (r.has('nps')) {
      const found = lookupPipe(r, ctx);
      usesDensity = true;
      const d = rho();
      if (found && d !== undefined) {
        kgPerM = factor * pipeKgPerM(found.row.od, found.row.wall, d);
        provenance = found.row.provenance;
        spec = `, ${halfLabel}NPS ${found.nps} SCH ${found.sch} (OD ${fmtDim(found.row.od)} × ${fmtDim(found.row.wall)})`;
      }
    } else r.fail('geometry.param-missing', 'kgPerM', 'needs kgPerM, od + wall, or nps + schedule.');

    if (!r.ok || dm === undefined || p === undefined || n === undefined || kgPerM === undefined)
      return undefined;
    const lengthM = helixLengthMm(dm, p, n) / 1000;
    return {
      kg: lengthM * kgPerM,
      lengthM,
      kgPerM,
      desc: bend
        ? `torus bend R ${fmtDim(dm / 2)}, ${fmtDim(n * 360)}° (L ${fmtSig(lengthM)} m)${spec}`
        : `torus Dm ${fmtDim(dm)}, p ${fmtDim(p)}, ${fmtDim(n)} turns (L ${fmtSig(lengthM)} m)${spec}`,
      usesDensity,
      tail: `${fmtSig(kgPerM)} kg/m`,
      provenance,
    };
  },

  pipe: (r, ctx, rho) => {
    const found = lookupPipe(r, ctx);
    const L = r.num('L');
    const d = rho();
    if (!r.ok || !found || L === undefined || d === undefined) return undefined;
    const kgPerM = pipeKgPerM(found.row.od, found.row.wall, d);
    const lengthM = L / 1000;
    return {
      kg: kgPerM * lengthM,
      kgPerM,
      lengthM,
      desc:
        `pipe NPS ${found.nps} SCH ${found.sch} (OD ${fmtDim(found.row.od)} × ${fmtDim(found.row.wall)}) ` +
        `× ${fmtDim(L)} L`,
      usesDensity: true,
      tail: `${fmtSig(kgPerM)} kg/m`,
      provenance: found.row.provenance,
    };
  },

  section: (r, ctx) => {
    if (r.has('kgPerM') && !r.has('designation')) {
      const kgPerM = r.num('kgPerM');
      const L = r.num('L');
      if (kgPerM === undefined || L === undefined) return undefined;
      const lengthM = L / 1000;
      return {
        kg: kgPerM * lengthM,
        kgPerM,
        lengthM,
        desc: `section ${fmtDim(L)} L`,
        usesDensity: false,
        tail: `${fmtSig(kgPerM)} kg/m`,
      };
    }
    const des = r.label('designation');
    const L = r.num('L');
    if (des === undefined) return undefined;
    let row: SectionRow | undefined;
    try {
      row = ctx.resolveSection?.(String(des));
    } catch {
      row = undefined;
    }
    if (!row) {
      r.fail('geometry.dataset-missing', 'designation', `the section tables have no "${des}".`);
      return undefined;
    }
    if (!Number.isFinite(row.kgPerM) || row.kgPerM < 0) {
      r.fail(
        'geometry.invalid',
        'designation',
        `section "${des}" has a weight per metre that cannot be used: ${row.kgPerM}.`,
      );
      return undefined;
    }
    if (L === undefined) return undefined;
    const lengthM = L / 1000;
    return {
      kg: row.kgPerM * lengthM,
      kgPerM: row.kgPerM,
      lengthM,
      desc: `section ${des} × ${fmtDim(L)} L`,
      usesDensity: false,
      tail: `${fmtSig(row.kgPerM)} kg/m`,
      provenance: row.provenance,
    };
  },

  revolve: (r, _ctx, rho) => {
    const solid = !r.has('t');
    const profile = r.points(
      'profile',
      solid ? 3 : 2,
      solid ? 'a solid revolve profile (closed)' : 'a revolve profile',
    );
    const sweep = r.num('sweepDeg', { optional: true }) ?? (r.has('sweepDeg') ? undefined : 360);
    if (sweep !== undefined && !(sweep > 0 && sweep <= 360))
      r.fail('geometry.param-invalid', 'sweepDeg', `sweepDeg must be in (0, 360] (got ${sweep}).`);
    if (profile && profile.some(([rr]) => rr < 0))
      r.fail('geometry.invalid', 'profile', 'profile radii must not be negative.');
    const t = solid ? undefined : r.num('t');
    const d = rho();
    if (!r.ok || !profile || sweep === undefined || d === undefined || (!solid && t === undefined))
      return undefined;
    if (solid) {
      const solidVolumeM3 = revolveSolidVolumeMm3(profile, sweep) * MM3_TO_M3;
      return {
        kg: solidVolumeM3 * d,
        solidVolumeM3,
        desc: `revolve ${profile.length} pts, ${fmtDim(sweep)}°, solid V ${fmtSig(solidVolumeM3)} m³`,
        usesDensity: true,
      };
    }
    const a = revolveSurfaceAreaMm2(profile, sweep);
    return plate(
      a,
      t!,
      d,
      `revolve ${profile.length} pts, ${fmtDim(sweep)}°, A ${fmtSig(a * MM2_TO_M2)} m² × t ${fmtDim(t!)} mm`,
    );
  },

  extrude: (r, _ctx, rho) => {
    const profile = r.points('profile', 3, 'an extrude profile (closed)');
    const L = r.num('L');
    const t = r.num('t', { optional: true });
    const d = rho();
    if (!r.ok || !profile || L === undefined || d === undefined) return undefined;
    const lengthM = L / 1000;
    if (t !== undefined) {
      const per = polygonPerimeterMm(profile);
      const u = plate(
        per * L,
        t,
        d,
        `extrude ${profile.length} pts, perimeter ${fmtDim(per)} × ${fmtDim(L)} L × t ${fmtDim(t)} mm (thin wall)`,
      );
      return { ...u, lengthM };
    }
    const a = polygonAreaMm2(profile);
    const solidVolumeM3 = a * MM2_TO_M2 * lengthM;
    return {
      kg: solidVolumeM3 * d,
      solidVolumeM3,
      lengthM,
      desc: `extrude ${profile.length} pts, A ${fmtSig(a)} mm² × ${fmtDim(L)} L (solid)`,
      usesDensity: true,
    };
  },

  tube: (r, _ctx, rho) => {
    const od = r.num('od');
    const wall = r.num('wall');
    const L = r.num('L');
    if (od !== undefined && wall !== undefined && wall > od / 2)
      r.fail('geometry.invalid', 'wall', `wall ${wall} exceeds half the OD ${od}.`);
    const d = rho();
    if (!r.ok || od === undefined || wall === undefined || L === undefined || d === undefined)
      return undefined;
    const kgPerM = pipeKgPerM(od, wall, d);
    const lengthM = L / 1000;
    return {
      kg: kgPerM * lengthM,
      kgPerM,
      lengthM,
      desc: `tube ${fmtDim(od)} × ${fmtDim(wall)} × ${fmtDim(L)} L`,
      usesDensity: true,
      tail: `${fmtSig(kgPerM)} kg/m`,
    };
  },

  bar: (r, _ctx, rho) => {
    const shape = r.label('shape');
    if (shape !== undefined && !(BAR_SHAPES as readonly (string | number)[]).includes(shape)) {
      r.fail('geometry.param-invalid', 'shape', `shape must be ${BAR_SHAPES.join(', ')} (got "${shape}").`);
      return undefined;
    }
    let area: number | undefined;
    let size = '';
    switch (shape as BarShape | undefined) {
      case 'round': {
        const dia = r.num('d');
        if (dia !== undefined) area = (Math.PI / 4) * dia * dia;
        size = `Ø${fmtDim(dia ?? 0)}`;
        break;
      }
      case 'square': {
        const w = r.num('w');
        if (w !== undefined) area = w * w;
        size = `${fmtDim(w ?? 0)} × ${fmtDim(w ?? 0)}`;
        break;
      }
      case 'flat': {
        const w = r.num('w');
        const t = r.num('t');
        if (w !== undefined && t !== undefined) area = w * t;
        size = `${fmtDim(w ?? 0)} × ${fmtDim(t ?? 0)}`;
        break;
      }
      case 'tee':
      case 'box': {
        const w = r.num('w');
        const h = r.num('h');
        const t = r.num('t');
        if (w === undefined || h === undefined || t === undefined) break;
        const walls = shape === 'box' ? 2 : 1;
        if (walls * t > Math.min(w, h))
          r.fail('geometry.invalid', 't', `thickness ${t} does not fit in ${w} × ${h}.`);
        // Tee: flange w·t + web (h − t)·t. Box: two walls w·t + two walls (h − 2t)·t.
        area = shape === 'box' ? 2 * t * (w + h - 2 * t) : (w + h - t) * t;
        size = `${fmtDim(w)} × ${fmtDim(h)} × t ${fmtDim(t)}`;
      }
    }
    // Straight (L), or bent to a ring of centreline diameter Dm.
    const ring = r.has('Dm') ? r.num('Dm') : undefined;
    const L = r.has('Dm') ? (ring === undefined ? undefined : Math.PI * ring) : r.num('L');
    const d = rho();
    if (!r.ok || area === undefined || L === undefined || d === undefined) return undefined;
    const lengthM = L / 1000;
    const solidVolumeM3 = area * MM2_TO_M2 * lengthM;
    const kgPerM = area * MM2_TO_M2 * d;
    return {
      kg: solidVolumeM3 * d,
      solidVolumeM3,
      lengthM,
      kgPerM,
      desc:
        `bar ${shape} ${size} mm` +
        (ring === undefined
          ? ` × ${fmtDim(L)} L`
          : `, ring of centre Ø${fmtDim(ring)} (L ${fmtSig(lengthM)} m)`),
      usesDensity: true,
      tail: `${fmtSig(kgPerM)} kg/m`,
    };
  },

  head: (r, _ctx, rho) => {
    const type = r.label('type');
    if (type !== undefined && !(HEAD_TYPES as readonly (string | number)[]).includes(type))
      r.fail('geometry.param-invalid', 'type', `type must be ${HEAD_TYPES.join(', ')} (got "${type}").`);
    const dia = r.num('d');
    const basis = readBasis(r);
    const t = r.num('t');
    const sf = r.num('sf', { optional: true });
    const rc = r.num('Rc', { optional: true });
    const rk = r.num('rk', { optional: true });
    const d = rho();
    if (!r.ok || dia === undefined || t === undefined || basis === undefined || d === undefined)
      return undefined;
    const g = headGeometry({
      type: type as HeadType,
      diameter: dia,
      basis,
      thickness: t,
      ...(sf === undefined ? {} : { straightFlange: sf }),
      ...(rc === undefined ? {} : { crownRadius: rc }),
      ...(rk === undefined ? {} : { knuckleRadius: rk }),
    });
    const bad = g.diagnostics.find((x) => x.severity === 'error');
    if (bad) {
      r.fail(bad.code, HEAD_PARAM[bad.path ?? ''] ?? 'd', bad.message);
      return undefined;
    }
    return {
      kg: g.solidVolumeM3 * d,
      areaM2: g.dish.areaMidM2 + g.straightFlange.areaMidM2,
      solidVolumeM3: g.solidVolumeM3,
      orderedVolumeM3: g.blankSolidVolumeM3,
      desc: `head ${g.basis.split(': ')[0]!}, solid ${fmtSig(g.solidVolumeM3)} m³`,
      usesDensity: true,
    };
  },

  helicoid: (r, _ctx, rho) => {
    const od = r.num('od');
    const id = r.num('id');
    const pitch = r.num('pitch');
    const turns = r.num('turns');
    const t = r.num('t');
    if (od !== undefined && id !== undefined && id > od)
      r.fail('geometry.invalid', 'id', `id ${id} is larger than od ${od}.`);
    const d = rho();
    if (
      !r.ok ||
      od === undefined ||
      id === undefined ||
      pitch === undefined ||
      turns === undefined ||
      t === undefined ||
      d === undefined
    )
      return undefined;
    const a = turns * helicoidTurnAreaMm2(od, id, pitch);
    return plate(
      a,
      t,
      d,
      `helicoid Ø${fmtDim(od)}/Ø${fmtDim(id)}, pitch ${fmtDim(pitch)}, ${fmtDim(turns)} turns ` +
        `(A ${fmtSig(a * MM2_TO_M2)} m²) × t ${fmtDim(t)} mm`,
    );
  },

  fixed: (r) => {
    const kg = r.num('kg');
    if (kg === undefined) return undefined;
    return { kg, desc: `fixed ${fmtSig(kg)} kg`, usesDensity: false, bareMass: true };
  },

  area: (r) => {
    const a = r.num('areaM2');
    const rate = r.num('kgPerM2');
    if (a === undefined || rate === undefined) return undefined;
    return {
      kg: a * rate,
      areaM2: a,
      desc: `area ${fmtDim(a)} m² × ${fmtDim(rate)} kg/m²`,
      usesDensity: false,
    };
  },

  volume: (r, _ctx, rho) => {
    const v = r.num('volumeM3');
    if (r.has('kgPerM3')) {
      const rate = r.num('kgPerM3');
      if (v === undefined || rate === undefined) return undefined;
      return { kg: v * rate, desc: `volume ${fmtDim(v)} m³ × ${fmtDim(rate)} kg/m³`, usesDensity: false };
    }
    // Solid of the primitive's material (ADR-0022): a body whose material volume is computed elsewhere
    // (dished heads, geometry/heads). `areaM2` is reported, not used; `orderedVolumeM3` gives the ordered mass.
    const a = r.num('areaM2', { optional: true });
    const vo = r.num('orderedVolumeM3', { optional: true });
    const d = rho();
    if (v === undefined || d === undefined || !r.ok) return undefined;
    const unit: Unit = { kg: v * d, solidVolumeM3: v, desc: `solid ${fmtSig(v)} m³`, usesDensity: true };
    if (a !== undefined) unit.areaM2 = a;
    if (vo !== undefined) unit.orderedVolumeM3 = vo;
    return unit;
  },
};

/** Adds 0 so that `-0` becomes `0` (a zero-mass hole is not "negative"). */
function z(n: number): number {
  return n + 0;
}

/**
 * Evaluates one primitive (docs/KERNEL.md §1): finished mass = formula × qty, with the area, solid volume,
 * length and kg/m it was computed from and a basis string (§11). Dimensions in mm, density kg/m³, masses kg,
 * areas m², volumes m³, lengths m. Params must already be numbers (expressions are resolved by `parts/`);
 * anything unusable becomes an error Diagnostic and the primitive weighs 0. Never throws.
 */
export function primitiveGeometry(primitive: Primitive, ctx: GeometryContext): PrimitiveGeometry {
  const r = new Params(primitive);
  const qtyOk = Number.isFinite(primitive.qty);
  if (!qtyOk) r.fail('geometry.param-invalid', 'qty', 'qty must be a finite number.');

  let densityChecked = false;
  const rho = (): number | undefined => {
    const d = ctx.densityKgM3;
    if (d !== undefined && Number.isFinite(d) && d > 0) return d;
    if (!densityChecked)
      r.fail('geometry.density-missing', undefined, 'no material density (kg/m³) resolved.');
    densityChecked = true;
    return undefined;
  };

  let unit: Unit | undefined;
  try {
    unit = KINDS[primitive.kind]?.(r, ctx, rho);
  } catch (e) {
    // Defensive: a formula must never take the evaluation down (kernel rules).
    r.fail(
      'geometry.internal',
      undefined,
      `could not be evaluated (${e instanceof Error ? e.message : String(e)}).`,
    );
    unit = undefined;
  }
  if (KINDS[primitive.kind] === undefined)
    r.fail('geometry.param-invalid', undefined, `unknown primitive kind "${primitive.kind}".`);

  const base = { primitiveId: primitive.id, kind: primitive.kind, qty: primitive.qty };
  if (!unit || !r.ok) {
    return {
      ...base,
      unitKg: 0,
      finishedKg: 0,
      // Diagnostic messages start with the name of the kind; the basis already names the kind.
      basis: `${primitive.kind} not evaluated: ${(r.diagnostics[0]?.message ?? 'invalid parameters.').replace(`${kindName(primitive.kind)}: `, '')}`,
      provenance: [],
      diagnostics: r.diagnostics,
    };
  }

  const qty = primitive.qty;
  const material = unit.usesDensity
    ? `, ${ctx.specLabel ? `${ctx.specLabel}, ` : ''}ρ ${fmtDim(ctx.densityKgM3!)}`
    : '';
  const tail = unit.tail ? `, ${unit.tail}` : '';
  const total = z(unit.kg * qty);
  const mass = unit.bareMass ? '' : ` → ${fmtSig(unit.kg)} kg`;
  const times = qty === 1 ? '' : ` × ${fmtDim(qty)} = ${fmtSig(total)} kg`;

  let ordered = '';
  let orderedKg: number | undefined;
  if (unit.orderedVolumeM3 !== undefined) {
    const oneKg = unit.orderedVolumeM3 * ctx.densityKgM3!;
    orderedKg = z(oneKg * qty);
    ordered =
      `; ordered ${fmtSig(unit.orderedVolumeM3)} m³ → ${fmtSig(oneKg)} kg` +
      (qty === 1 ? '' : ` × ${fmtDim(qty)} = ${fmtSig(orderedKg)} kg`);
  }
  const note = primitive.note ? `${primitive.note}: ` : '';

  const out: PrimitiveGeometry = {
    ...base,
    unitKg: unit.kg,
    finishedKg: total,
    basis: `${note}${unit.desc}${material}${tail}${mass}${times}${ordered}`,
    provenance: unit.provenance ? [unit.provenance] : [],
    diagnostics: [],
  };
  if (unit.areaM2 !== undefined) out.areaM2 = z(unit.areaM2 * qty);
  if (unit.solidVolumeM3 !== undefined) out.solidVolumeM3 = z(unit.solidVolumeM3 * qty);
  if (unit.lengthM !== undefined) out.lengthM = z(unit.lengthM * qty);
  if (unit.kgPerM !== undefined) out.kgPerM = unit.kgPerM;
  if (orderedKg !== undefined) out.orderedKg = orderedKg;
  return out;
}

/**
 * A line item's finished mass, kg (docs/KERNEL.md §1): Σ of its primitives' signed `finishedKg`, floored at 0
 * with a `line.negative-mass` warning when more is removed than added. Round-off within 10⁻⁹ of the gross
 * mass is treated as exactly 0.
 */
export function sumLineMass(
  lineId: string,
  primitiveKgs: readonly number[],
): { finishedKg: number; diagnostics: Diagnostic[] } {
  let sum = 0;
  let gross = 0;
  for (const kg of primitiveKgs) {
    sum += kg;
    gross += Math.abs(kg);
  }
  if (Math.abs(sum) <= 1e-9 * gross) return { finishedKg: 0, diagnostics: [] };
  if (sum < 0) {
    return {
      finishedKg: 0,
      diagnostics: [
        {
          severity: 'warning',
          code: 'line.negative-mass',
          message: `Line mass is ${fmtSig(sum)} kg (more removed than added); counted as 0 kg.`,
          sourceId: lineId,
        },
      ],
    };
  }
  return { finishedKg: sum, diagnostics: [] };
}

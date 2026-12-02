// Tank access (docs/KERNEL.md §7, §7.2, PRD §10 "Access", ADR-0070): the spiral stairway with its handrail along
// the helix, or a ladder with cage (`body.stairs`), and the handrail along the roof edge (`body.roofHandrail`).
// Platforms on a tank are Platforms-tab items (`platformsBuilder`, hosted on the course at their elevation).
// Rates are kg/m as entered; the handrail falls back to the `preset.handrail` row platforms use. Lengths mm
// (metres in the masses), masses kg.
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { presetNumber } from '../internals';
import {
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_PLATFORM_CLEARANCE_MM,
  tankInsulationThickness,
} from '../platforms';
import { tankShellOdAtMm } from './courses';

/** Stair angle to the horizontal assumed when a spiral stairway gives no `turns`, degrees (ADR-0070, Review). */
export const DEFAULT_STAIR_ANGLE_DEG = 45;

/** Helix of a spiral stairway (KERNEL §7.2). */
export interface SpiralStairGeometry {
  /** Revolutions: entered, or H / (π·D_h·tan α) at the default angle. */
  turns: number;
  /** Horizontal run along the helix π·D_h·turns, m. */
  runM: number;
  /** Helix length √(run² + H²), m. */
  lengthM: number;
  /** Angle to the horizontal atan(H / run), degrees. */
  angleDeg: number;
  /** True when `turns` was not given and the `DEFAULT_STAIR_ANGLE_DEG` stair was assumed. */
  turnsDefaulted: boolean;
}

/**
 * Spiral stairway helix (KERNEL §7): length = √((π·D_h·turns)² + H²), D_h the helix diameter and H the rise, mm
 * in, metres out. Without `turns` the stair rises at `DEFAULT_STAIR_ANGLE_DEG`: run = H / tan α, length =
 * H / sin α, turns = run / (π·D_h).
 */
export function spiralStairGeometry(args: {
  helixDiameterMm: number;
  heightMm: number;
  turns?: number | undefined;
}): SpiralStairGeometry {
  const H = args.heightMm / 1000;
  const circ = (Math.PI * args.helixDiameterMm) / 1000;
  if (args.turns !== undefined) {
    const runM = circ * args.turns;
    return {
      turns: args.turns,
      runM,
      lengthM: Math.hypot(runM, H),
      angleDeg: (Math.atan2(H, runM) * 180) / Math.PI,
      turnsDefaulted: false,
    };
  }
  const a = (DEFAULT_STAIR_ANGLE_DEG * Math.PI) / 180;
  const runM = H / Math.tan(a);
  return {
    turns: circ > 0 ? runM / circ : 0,
    runM,
    lengthM: Math.hypot(runM, H),
    angleDeg: DEFAULT_STAIR_ANGLE_DEG,
    turnsDefaulted: true,
  };
}

/** Line id of the stairway or ladder: `<equipmentId>:stairs`. */
export function tankStairsLineId(equipmentId: string): string {
  return `${equipmentId}:stairs`;
}

/** Line id of the roof-edge handrail: `<equipmentId>:roof-handrail`. */
export function tankRoofHandrailLineId(equipmentId: string): string {
  return `${equipmentId}:roof-handrail`;
}

type HandrailRate = { value: number; provenance?: Provenance } | undefined;

/** The entered handrail kg/m, else the `preset.handrail` default row (missing → its diagnostic on `path`). */
function handrailRate(
  entered: number | undefined,
  ctx: Pick<BuilderContext, 'datasets'>,
  sourceId: string,
  path: string,
  diagnostics: Diagnostic[],
): HandrailRate {
  if (entered !== undefined) return { value: entered };
  const r = presetNumber(ctx.datasets, 'handrail', DEFAULT_HANDRAIL_PRESET, 'kgPerM');
  if (r.ok) return { value: r.value, provenance: r.provenance };
  diagnostics.push({ ...r.diagnostic, sourceId, path });
  return undefined;
}

const plural = (n: number, one: string) => `${fmtSig(n)} ${n > 1 ? `${one}s` : one}`;

/**
 * Stairway or ladder line (KERNEL §7.2): `<eq>:stairs`, source `elements`, sourceId the equipment, category
 * `platform`.
 * - spiral: D_h = bottom-course OD + 2·insulation + 2·(clearance ?? 50) + width (0 → the inner edge);
 *   `:stair` `fixed(L × kg/m)`, `:handrail` `fixed(L × handrail kg/m)` (`preset.handrail` default, 0 → none),
 *   L = `spiralStairGeometry` length; no `turns` → the 45° stair and info `tank.stairs-angle-default`.
 * - ladder: `:ladder` `fixed(H × kg/m)`, `:cage` `fixed(H × cage kg/m)` when given; spiral-only fields entered
 *   are info `tank.stairs-ignored`.
 */
function stairItems(
  ctx: Pick<BuilderContext, 'equipment' | 'datasets'>,
  body: TankBody,
  stairs: NonNullable<TankBody['stairs']>,
): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const eq = ctx.equipment;
  const diagnostics: Diagnostic[] = [];
  const id = tankStairsLineId(eq.id);
  const primitives: Primitive[] = [];
  const provenance: Record<string, Provenance[]> = {};
  const H = stairs.height;
  let label: string;

  if (stairs.type === 'spiral') {
    const od = tankShellOdAtMm(body, 0);
    const tIns = tankInsulationThickness(eq);
    const clearance = stairs.clearance ?? DEFAULT_PLATFORM_CLEARANCE_MM;
    const width = stairs.width ?? 0;
    const dh = od + 2 * tIns + 2 * clearance + width;
    const g = spiralStairGeometry({ helixDiameterMm: dh, heightMm: H, turns: stairs.turns });
    const helix =
      `helix D_h ${fmtDim(dh)} (OD ${fmtDim(od)}` +
      (tIns > 0 ? ` + 2 × ${fmtDim(tIns)} insulation` : '') +
      ` + 2 × ${fmtDim(clearance)} clearance` +
      (width > 0 ? ` + ${fmtDim(width)} width` : '') +
      `), ${plural(g.turns, 'turn')}` +
      (g.turnsDefaulted ? ` (${fmtSig(g.angleDeg)}° default)` : '') +
      `, H ${fmtDim(H)}: √((π × ${fmtSig(dh / 1000)} × ${fmtSig(g.turns)})² + ${fmtSig(H / 1000)}²) = ${fmtSig(g.lengthM)} m`;
    if (g.turnsDefaulted)
      diagnostics.push({
        severity: 'info',
        code: 'tank.stairs-angle-default',
        message: `Spiral stairway: no turns given; a ${fmtSig(DEFAULT_STAIR_ANGLE_DEG)}° stair is assumed (${fmtSig(g.turns)} turn, ${fmtSig(g.lengthM)} m along the helix).`,
        sourceId: eq.id,
        path: 'body.stairs.turns',
      });
    primitives.push({
      id: `${id}:stair`,
      kind: 'fixed',
      params: { kg: g.lengthM * stairs.kgPerM },
      qty: 1,
      note: `stair ${helix} × ${fmtSig(stairs.kgPerM)} kg/m`,
    });
    const rail = handrailRate(stairs.handrailKgPerM, ctx, eq.id, 'body.stairs.handrailKgPerM', diagnostics);
    if (rail && rail.value > 0) {
      primitives.push({
        id: `${id}:handrail`,
        kind: 'fixed',
        params: { kg: g.lengthM * rail.value },
        qty: 1,
        note: `handrail along the helix ${fmtSig(g.lengthM)} m × ${fmtSig(rail.value)} kg/m`,
      });
      if (rail.provenance) provenance[`${id}:handrail`] = [rail.provenance];
    }
    label = `Spiral stairway H ${fmtDim(H)}, ${g.turnsDefaulted ? `${fmtSig(DEFAULT_STAIR_ANGLE_DEG)}°` : plural(g.turns, 'turn')}`;
  } else {
    primitives.push({
      id: `${id}:ladder`,
      kind: 'fixed',
      params: { kg: (H / 1000) * stairs.kgPerM },
      qty: 1,
      note: `ladder ${fmtSig(H / 1000)} m × ${fmtSig(stairs.kgPerM)} kg/m`,
    });
    const cage = stairs.cageKgPerM !== undefined && stairs.cageKgPerM > 0;
    if (cage)
      primitives.push({
        id: `${id}:cage`,
        kind: 'fixed',
        params: { kg: (H / 1000) * stairs.cageKgPerM! },
        qty: 1,
        note: `cage ${fmtSig(H / 1000)} m × ${fmtSig(stairs.cageKgPerM!)} kg/m`,
      });
    const ignored = (['handrailKgPerM', 'turns', 'clearance', 'width'] as const).filter(
      (k) => stairs[k] !== undefined,
    );
    if (ignored.length > 0)
      diagnostics.push({
        severity: 'info',
        code: 'tank.stairs-ignored',
        message: `Ladder: ${ignored.join(', ')} apply to a spiral stairway only and are ignored.`,
        sourceId: eq.id,
        path: 'body.stairs',
      });
    label = `Ladder H ${fmtDim(H)}${cage ? ' with cage' : ''}`;
  }

  const line: LineItem = {
    id,
    source: 'elements',
    sourceId: eq.id,
    label,
    category: 'platform',
    primitives,
    flags: {},
  };
  return { items: [{ line, provenance }], diagnostics };
}

/**
 * Roof-edge handrail (KERNEL §7.2): `<eq>:roof-handrail` (source `elements`, category `platform`), `:handrail`
 * `fixed((span/360) · π · OD_top × kg/m)`, OD_top the top course's OD; kg/m entered ?? `preset.handrail` default;
 * 0 → no line.
 */
function roofHandrailItems(
  ctx: Pick<BuilderContext, 'equipment' | 'datasets'>,
  body: TankBody,
  roofHandrail: NonNullable<TankBody['roofHandrail']>,
): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const eq = ctx.equipment;
  const diagnostics: Diagnostic[] = [];
  const rail = handrailRate(roofHandrail.kgPerM, ctx, eq.id, 'body.roofHandrail.kgPerM', diagnostics);
  if (!rail || !(rail.value > 0)) return { items: [], diagnostics };
  const id = tankRoofHandrailLineId(eq.id);
  const od = tankShellOdAtMm(body, Number.POSITIVE_INFINITY);
  const span = roofHandrail.spanDeg;
  const L = (span / 360) * Math.PI * od;
  const line: LineItem = {
    id,
    source: 'elements',
    sourceId: eq.id,
    label: `Roof handrail ${fmtSig(span)}°`,
    category: 'platform',
    primitives: [
      {
        id: `${id}:handrail`,
        kind: 'fixed',
        params: { kg: (L / 1000) * rail.value },
        qty: 1,
        note: `roof-edge handrail ${fmtSig(span)}°/360 × π × ${fmtDim(od)} = ${fmtSig(L / 1000)} m × ${fmtSig(rail.value)} kg/m`,
      },
    ],
    flags: {},
  };
  const provenance: Record<string, Provenance[]> = rail.provenance
    ? { [`${id}:handrail`]: [rail.provenance] }
    : {};
  return { items: [{ line, provenance }], diagnostics };
}

/** Access lines of a tank body (KERNEL §7.2): the stairway or ladder, then the roof-edge handrail. */
export function accessItems(ctx: Pick<BuilderContext, 'equipment' | 'datasets'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const body = ctx.equipment.body;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  if (body.kind !== 'tank') return { items, diagnostics };
  for (const out of [
    body.stairs ? stairItems(ctx, body, body.stairs) : undefined,
    body.roofHandrail ? roofHandrailItems(ctx, body, body.roofHandrail) : undefined,
  ]) {
    if (!out) continue;
    items.push(...out.items);
    diagnostics.push(...out.diagnostics);
  }
  return { items, diagnostics };
}

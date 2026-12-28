// Tank access (docs/KERNEL.md §7, §7.4, PRD §10 "Access", ADR-0070): the spiral stairway (`body.stairs`) as
// stringers, treads and handrails along their helices (or a lump kg/m along the centreline helix), a ladder with
// cage, and the handrail along the roof edge (`body.roofHandrail`). Platforms on a tank are Platforms-tab items
// (`platformsBuilder`, hosted on the course at their elevation). Stair width, rise, tread and the inner-handrail
// clearance come from `rules.tank` (IS 803:1976 7.7.2), ladder and cage kg/m from `preset.ladder`, handrail kg/m
// from `preset.handrail`; entered values win. Lengths mm (metres in the masses), masses kg.
import { fmtDim, fmtSig } from '../../geometry/format';
import type { DatasetResolver } from '../../datasets/resolve';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import {
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_PLATFORM_CLEARANCE_MM,
  ladderPrimitives,
  rateOrPreset,
  tankInsulationThickness,
} from '../platforms';
import { tankShellOdAtMm } from './courses';

/** `rules.tank` rows the stairway reads (IS 803:1976 7.7.2), column `value`, mm. */
export const STAIR_RULES = {
  width: 'STAIR WIDTH',
  rise: 'STAIR RISE',
  tread: 'STAIR TREAD WIDTH',
  innerHandrailClearance: 'STAIR INNER HANDRAIL CLEARANCE',
} as const;

/** Helices of a spiral stairway (KERNEL §7.4): inner stringer, centreline, outer stringer. */
export interface SpiralStairGeometry {
  /** Revolutions: entered, or run_c / (π·D_c) with run_c = H · tread / rise. */
  turns: number;
  turnsFromRiseTread: boolean;
  /** D_i (inner stringer), D_c = D_i + width, D_o = D_i + 2·width, mm. */
  innerDiameterMm: number;
  centreDiameterMm: number;
  outerDiameterMm: number;
  /** Helix lengths √((π·D·turns)² + H²), m. */
  innerM: number;
  centreM: number;
  outerM: number;
  /** Centreline angle to the horizontal atan(H / (π·D_c·turns)), degrees. */
  angleDeg: number;
}

/**
 * Spiral stairway helices (KERNEL §7): L(D) = √((π·D·turns)² + H²) at D_i, D_c = D_i + w and D_o = D_i + 2·w
 * (mm in, metres out). Without `turns` the centreline climbs at rise/tread (`rules.tank`): run_c = H · tread /
 * rise, turns = run_c / (π·D_c). Neither → undefined.
 */
export function spiralStairGeometry(args: {
  innerDiameterMm: number;
  widthMm: number;
  heightMm: number;
  turns?: number | undefined;
  riseMm?: number | undefined;
  treadMm?: number | undefined;
}): SpiralStairGeometry | undefined {
  const H = args.heightMm / 1000;
  const di = args.innerDiameterMm;
  const dc = di + args.widthMm;
  const dOut = di + 2 * args.widthMm;
  let turns = args.turns;
  const fromRise = turns === undefined;
  if (turns === undefined) {
    if (!(args.riseMm! > 0) || !(args.treadMm! > 0) || !(dc > 0)) return undefined;
    turns = (H * args.treadMm!) / args.riseMm! / ((Math.PI * dc) / 1000);
  }
  const L = (d: number) => Math.hypot((Math.PI * d * turns) / 1000, H);
  const runC = (Math.PI * dc * turns) / 1000;
  return {
    turns,
    turnsFromRiseTread: fromRise,
    innerDiameterMm: di,
    centreDiameterMm: dc,
    outerDiameterMm: dOut,
    innerM: L(di),
    centreM: L(dc),
    outerM: L(dOut),
    angleDeg: (Math.atan2(H, runC) * 180) / Math.PI,
  };
}

/** Treads of a stair of height H, mm: risers = ceil(H / rise) (10⁻⁹ slack), treads = risers − 1 (the top lands). */
export function spiralStairTreads(heightMm: number, riseMm: number): number {
  if (!(heightMm > 0) || !(riseMm > 0)) return 0;
  return Math.max(0, Math.ceil((heightMm / riseMm) * (1 - 1e-9)) - 1);
}

/** Line id of the stairway or ladder: `<equipmentId>:stairs`. */
export function tankStairsLineId(equipmentId: string): string {
  return `${equipmentId}:stairs`;
}

/** Line id of the roof-edge handrail: `<equipmentId>:roof-handrail`. */
export function tankRoofHandrailLineId(equipmentId: string): string {
  return `${equipmentId}:roof-handrail`;
}

type Rate = { value: number; provenance?: Provenance } | undefined;

/** The entered handrail kg/m, else the `preset.handrail` default row (missing → its diagnostic on `path`). */
function handrailRate(
  entered: number | undefined,
  datasets: DatasetResolver,
  sourceId: string,
  path: string,
  diagnostics: Diagnostic[],
): Rate {
  return rateOrPreset(
    entered,
    datasets,
    { group: 'handrail', key: DEFAULT_HANDRAIL_PRESET, column: 'kgPerM' },
    { sourceId, path },
    diagnostics,
  );
}

/** An entered value, else `rules.tank` row `key` column `value` (a miss → its diagnostic on `path`). */
function ruleValue(
  entered: number | undefined,
  datasets: DatasetResolver,
  key: string,
  where: { sourceId: string; path: string },
  diagnostics: Diagnostic[],
): Rate {
  if (entered !== undefined) return { value: entered };
  const r = datasets.row('rules.tank', key);
  if (!r.ok) {
    diagnostics.push({ ...r.diagnostic, sourceId: where.sourceId, path: where.path });
    return undefined;
  }
  const v = r.value.values['value'];
  if (typeof v === 'number' && Number.isFinite(v)) return { value: v, provenance: r.value.provenance };
  diagnostics.push({
    severity: 'error',
    code: 'dataset.value-missing',
    message: `The tank rules have no usable value for ${key}.`,
    sourceId: where.sourceId,
    path: where.path,
  });
  return undefined;
}

const plural = (n: number, one: string) => `${fmtSig(n)} ${n > 1 ? `${one}s` : one}`;

type Stairs = NonNullable<TankBody['stairs']>;
const SPIRAL_ONLY = [
  'handrailKgPerM',
  'turns',
  'clearance',
  'width',
  'stringerSectionId',
  'treadKgPerM2',
  'treadPresetId',
] as const;

/**
 * Stairway or ladder line (KERNEL §7.4): `<eq>:stairs`, source `elements`, sourceId the equipment, category
 * `platform`. Spiral: D_i = bottom-course OD + 2·insulation + 2·(clearance ?? 50), width ?? rules STAIR WIDTH;
 * helices from `spiralStairGeometry` (no turns → rise/tread, info `tank.stairs-turns-from-rise`). With `kgPerM`:
 * `:stair` L_c × kg/m. Without: `:stringer-inner` / `:stringer-outer` `section(stringerSectionId, L_i / L_o)`
 * (none → warning `tank.stairs-stringer-missing`), `:treads` `area(n · width · tread, kg/m²)`, n =
 * `spiralStairTreads`, kg/m² = treadKgPerM2 ?? preset.platform(treadPresetId) (none → warning
 * `tank.stairs-tread-missing`). Both: `:handrail` L_o × kg/m, plus `:handrail-inner` L_i × kg/m when clearance >
 * rules STAIR INNER HANDRAIL CLEARANCE. Ladder: `ladderPrimitives` (preset.ladder defaults).
 */
function stairItems(
  ctx: Pick<BuilderContext, 'equipment' | 'datasets'>,
  body: TankBody,
  stairs: Stairs,
): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const eq = ctx.equipment;
  const ds = ctx.datasets;
  const diagnostics: Diagnostic[] = [];
  const id = tankStairsLineId(eq.id);
  const at = (f: string) => ({ sourceId: eq.id, path: `body.stairs.${f}` });
  const primitives: Primitive[] = [];
  const provenance: Record<string, Provenance[]> = {};
  const rulesUsed: Provenance[] = [];
  const keep = (r: Rate) => {
    if (r?.provenance) rulesUsed.push(r.provenance);
    return r;
  };
  const H = stairs.height;
  const ignored = (keys: readonly (keyof Stairs)[], what: string) => {
    const set = keys.filter((k) => stairs[k] !== undefined);
    if (set.length > 0)
      diagnostics.push({
        severity: 'info',
        code: 'tank.stairs-ignored',
        message: `${what}: ${set.join(', ')} ${set.length === 1 ? 'is' : 'are'} not used and ignored.`,
        sourceId: eq.id,
        path: 'body.stairs',
      });
  };
  let label: string;

  if (stairs.type === 'ladder') {
    const out = ladderPrimitives(id, stairs, ds, { sourceId: eq.id, path: 'body.stairs' });
    primitives.push(...out.primitives);
    Object.assign(provenance, out.provenance);
    diagnostics.push(...out.diagnostics);
    ignored(SPIRAL_ONLY, 'Ladder (spiral stairway fields)');
    label = `Ladder H ${fmtDim(H)}${out.primitives.some((p) => p.id === `${id}:cage`) ? ' with cage' : ''}`;
  } else {
    const lump = stairs.kgPerM !== undefined;
    ignored(['cage', 'cageKgPerM'], 'Spiral stairway (ladder fields)');
    if (lump) ignored(['stringerSectionId', 'treadKgPerM2', 'treadPresetId'], 'Spiral stairway with a kg/m');
    const od = tankShellOdAtMm(body, 0);
    const tIns = tankInsulationThickness(eq);
    const clearance = stairs.clearance ?? DEFAULT_PLATFORM_CLEARANCE_MM;
    const di = od + 2 * tIns + 2 * clearance;
    const width = keep(ruleValue(stairs.width, ds, STAIR_RULES.width, at('width'), diagnostics))?.value ?? 0;
    const needTreads = !lump;
    const needRise = stairs.turns === undefined || needTreads;
    const rise = needRise
      ? keep(ruleValue(undefined, ds, STAIR_RULES.rise, at('turns'), diagnostics))
      : undefined;
    const tread =
      stairs.turns === undefined || needTreads
        ? keep(ruleValue(undefined, ds, STAIR_RULES.tread, at('turns'), diagnostics))
        : undefined;
    const g = spiralStairGeometry({
      innerDiameterMm: di,
      widthMm: width,
      heightMm: H,
      turns: stairs.turns,
      riseMm: rise?.value,
      treadMm: tread?.value,
    });
    if (!g) return { items: [], diagnostics };
    if (g.turnsFromRiseTread)
      diagnostics.push({
        severity: 'info',
        code: 'tank.stairs-turns-from-rise',
        message:
          `Spiral stairway: no turns given; the centreline climbs at rise ${fmtDim(rise!.value)} / tread ` +
          `${fmtDim(tread!.value)} = ${fmtSig(g.angleDeg)}° (${fmtSig(g.turns)} turn, ${fmtSig(g.centreM)} m).`,
        sourceId: eq.id,
        path: 'body.stairs.turns',
      });
    const D = (d: number, m: number) =>
      `√((π × ${fmtSig(d / 1000)} × ${fmtSig(g.turns)})² + ${fmtSig(H / 1000)}²) = ${fmtSig(m)} m`;
    const place =
      `D_i ${fmtDim(di)} = OD ${fmtDim(od)}` +
      (tIns > 0 ? ` + 2 × ${fmtDim(tIns)} insulation` : '') +
      ` + 2 × ${fmtDim(clearance)} clearance; width ${fmtDim(width)}; ${plural(g.turns, 'turn')}` +
      (g.turnsFromRiseTread ? ` (rise/tread → ${fmtSig(g.angleDeg)}°)` : '') +
      `; H ${fmtDim(H)}`;

    if (lump) {
      primitives.push({
        id: `${id}:stair`,
        kind: 'fixed',
        params: { kg: g.centreM * stairs.kgPerM! },
        qty: 1,
        note: `stair along the centreline helix (${place}): D ${fmtDim(g.centreDiameterMm)}, ${D(g.centreDiameterMm, g.centreM)} × ${fmtSig(stairs.kgPerM!)} kg/m`,
      });
    } else {
      if (stairs.stringerSectionId !== undefined) {
        for (const [side, d, m] of [
          ['inner', g.innerDiameterMm, g.innerM],
          ['outer', g.outerDiameterMm, g.outerM],
        ] as const)
          primitives.push({
            id: `${id}:stringer-${side}`,
            kind: 'section',
            params: { designation: stairs.stringerSectionId, L: m * 1000 },
            qty: 1,
            form: 'section',
            note: `${side} stringer ${stairs.stringerSectionId} on D ${fmtDim(d)} (${place}): L = ${D(d, m)}`,
          });
      } else
        diagnostics.push({
          severity: 'warning',
          code: 'tank.stairs-stringer-missing',
          message: 'Spiral stairway: no stringer section; the stringers are left out.',
          ...at('stringerSectionId'),
        });
      const n = rise && tread ? spiralStairTreads(H, rise.value) : 0;
      let treadRate: Rate;
      if (stairs.treadKgPerM2 !== undefined) treadRate = { value: stairs.treadKgPerM2 };
      else if (stairs.treadPresetId !== undefined)
        treadRate = rateOrPreset(
          undefined,
          ds,
          { group: 'platform', key: stairs.treadPresetId, column: 'kgPerM2' },
          at('treadPresetId'),
          diagnostics,
        );
      else
        diagnostics.push({
          severity: 'warning',
          code: 'tank.stairs-tread-missing',
          message:
            'Spiral stairway: no tread weight (kg/m², or a grating from the list); the treads are left out.',
          ...at('treadKgPerM2'),
        });
      if (treadRate && n > 0 && tread) {
        const area = n * (width / 1000) * (tread.value / 1000);
        primitives.push({
          id: `${id}:treads`,
          kind: 'area',
          params: { areaM2: area, kgPerM2: treadRate.value },
          qty: 1,
          note: `${n} treads × ${fmtDim(width)} × ${fmtDim(tread.value)} mm (risers ceil(${fmtDim(H)} / ${fmtDim(rise!.value)}) − 1) = ${fmtSig(area)} m²`,
        });
        if (treadRate.provenance) provenance[`${id}:treads`] = [treadRate.provenance];
      }
    }

    const rail = handrailRate(stairs.handrailKgPerM, ds, eq.id, 'body.stairs.handrailKgPerM', diagnostics);
    if (rail && rail.value > 0) {
      const inner = keep(
        ruleValue(undefined, ds, STAIR_RULES.innerHandrailClearance, at('clearance'), diagnostics),
      );
      for (const [pid, side, d, m] of [
        ['handrail', 'outer', g.outerDiameterMm, g.outerM],
        ...(inner && clearance > inner.value
          ? [['handrail-inner', 'shell-side', g.innerDiameterMm, g.innerM]]
          : []),
      ] as [string, string, number, number][]) {
        primitives.push({
          id: `${id}:${pid}`,
          kind: 'fixed',
          params: { kg: m * rail.value },
          qty: 1,
          note:
            `${side} handrail on D ${fmtDim(d)}: ${D(d, m)} × ${fmtSig(rail.value)} kg/m` +
            (pid === 'handrail-inner' ? ` (clearance ${fmtDim(clearance)} > ${fmtDim(inner!.value)})` : ''),
        });
        if (rail.provenance) provenance[`${id}:${pid}`] = [rail.provenance];
      }
    }
    label = `Spiral stairway H ${fmtDim(H)}, ${plural(g.turns, 'turn')}`;
  }

  if (primitives.length === 0) return { items: [], diagnostics };
  if (rulesUsed.length > 0) {
    const first = primitives[0]!.id;
    provenance[first] = [...(provenance[first] ?? []), ...rulesUsed];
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
 * Roof-edge handrail (KERNEL §7.4): `<eq>:roof-handrail` (source `elements`, category `platform`), `:handrail`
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
  const rail = handrailRate(
    roofHandrail.kgPerM,
    ctx.datasets,
    eq.id,
    'body.roofHandrail.kgPerM',
    diagnostics,
  );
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

/** Access lines of a tank body (KERNEL §7.4): the stairway or ladder, then the roof-edge handrail. */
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

// Tank roofs (docs/KERNEL.md §7.4, PRD §10, ADR-0071): the roof plates of a self-supported or supported cone, a
// dome or a flat roof, developed over the outside of the top shell course, with the lap-weld allowance, and the
// stiffener grid under a flat roof. A supported cone's rafters, girders and columns are their own area (M6 item 5),
// which reads `tankRoof` for the slant length and rise. Lengths mm, areas m², volumes m³. The builder never
// weighs: geometry/ does, with the material evaluate/ resolves (the plate form-default; the roof has no material
// field).
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { sectionGridItem } from './sections';

type Roof = TankBody['roof'];
type RoofType = Roof['type'];

/** Geometry of a tank roof (KERNEL §7.4), as the roof form, the sketch and the roof structure read it. */
export interface TankRoofGeometry {
  type: RoofType;
  /** Lap allowance in force: `roof.lapPct` ?? the project's `lapAllowancePct.roof` (fraction). */
  lapPct: number;
  thicknessMm: number;
  /** Dr = ID + 2·t_top (outside of the top shell course), mm. */
  edgeDiameterMm: number;
  /** Rr = Dr / 2, mm. */
  radiusMm: number;
  /** Height of the apex over the roof edge, mm: cone slope·Rr; dome Rd − √(Rd² − Rr²); flat 0. Undefined when not computable. */
  riseMm?: number;
  /** Cone only: edge to apex along the surface √(Rr² + rise²), mm (a rafter's geometry length, M6 item 5). */
  slantLengthMm?: number;
  /** Developed (covered) area, m²: cone π·Rr·slant; dome 2π·Rd·rise; flat π/4·Dr². Undefined on an input error. */
  areaM2?: number;
  /** area × (1 + lap), m². */
  plateAreaM2?: number;
  /** plateArea × t, m³ (× ρ = finished kg). */
  volumeM3?: number;
  /** Input problems (no `sourceId`; the builder adds the equipment's). */
  diagnostics: Diagnostic[];
}

/** Optional roof fields and the roof types that use them; on any other type the field is ignored (info). */
const FIELD_TYPES: readonly [keyof Roof, readonly RoofType[], string][] = [
  ['slope', ['cone-self', 'cone-supported'], 'slope'],
  ['domeRadius', ['dome'], 'dome radius'],
  ['stiffeners', ['flat'], 'stiffener grid'],
  ['rafters', ['cone-supported'], 'rafters'],
  ['girders', ['cone-supported'], 'girders'],
  ['columns', ['cone-supported'], 'columns'],
];

const TYPE_NAME: Record<RoofType, string> = {
  'cone-self': 'self-supported cone roof',
  'cone-supported': 'supported cone roof',
  dome: 'dome roof',
  flat: 'flat roof',
};

/**
 * Tank roof geometry (KERNEL §7.4), pure. The roof plates cover a circle of Dr = ID + 2·t_top (t_top = top course
 * thickness): a cone of rise slope·Rr has the lateral area π·Rr·√(Rr² + rise²); a dome (spherical cap) of radius
 * Rd has rise Rd − √(Rd² − Rr²) and area 2π·Rd·rise; a flat roof π/4·Dr². Plate area = area × (1 + lap), lap =
 * `roof.lapPct` ?? `opts.lapPct`. A cone without a slope, a dome without a radius or with Rd < Rr → error, no
 * area. A field the roof type does not use → info `tank.roof-field-ignored`. Lengths mm, areas m², volumes m³.
 */
export function tankRoof(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>,
  opts: { lapPct: number },
): TankRoofGeometry {
  const roof = body.roof;
  const lapPct = roof.lapPct ?? opts.lapPct;
  const tTop = body.courses[body.courses.length - 1]?.thickness ?? 0;
  const Dr = body.diameter + 2 * tTop;
  const Rr = Dr / 2;
  const diagnostics: Diagnostic[] = [];
  const out: TankRoofGeometry = {
    type: roof.type,
    lapPct,
    thicknessMm: roof.thickness,
    edgeDiameterMm: Dr,
    radiusMm: Rr,
    diagnostics,
  };

  for (const [field, types, name] of FIELD_TYPES) {
    if (roof[field] === undefined || types.includes(roof.type)) continue;
    diagnostics.push({
      severity: 'info',
      code: 'tank.roof-field-ignored',
      message: `The ${name} is not used by a ${TYPE_NAME[roof.type]}; ignored.`,
      path: `body.roof.${field}`,
    });
  }

  let areaM2: number | undefined;
  if (roof.type === 'cone-self' || roof.type === 'cone-supported') {
    if (roof.slope === undefined) {
      diagnostics.unshift({
        severity: 'error',
        code: 'tank.roof-slope-missing',
        message: `A ${TYPE_NAME[roof.type]} needs a slope (rise over run, 1:16 → 0.0625); the roof plates are not weighed.`,
        path: 'body.roof.slope',
      });
    } else {
      const rise = roof.slope * Rr;
      const slant = Math.sqrt(Rr * Rr + rise * rise);
      out.riseMm = rise;
      out.slantLengthMm = slant;
      areaM2 = Math.PI * Rr * slant * 1e-6;
    }
  } else if (roof.type === 'dome') {
    const Rd = roof.domeRadius;
    if (Rd === undefined) {
      diagnostics.unshift({
        severity: 'error',
        code: 'tank.roof-dome-radius-missing',
        message: 'A dome roof needs its dome (sphere) radius; the roof plates are not weighed.',
        path: 'body.roof.domeRadius',
      });
    } else if (Rd < Rr) {
      diagnostics.unshift({
        severity: 'error',
        code: 'tank.roof-dome-radius-too-small',
        message:
          `Dome radius ${fmtDim(Rd)} mm is smaller than the roof's radius ${fmtDim(Rr)} mm (Ø ${fmtDim(Dr)} over the ` +
          `top course); a sphere that small cannot span the shell. The roof plates are not weighed.`,
        path: 'body.roof.domeRadius',
      });
    } else {
      const rise = Rd - Math.sqrt(Rd * Rd - Rr * Rr);
      out.riseMm = rise;
      areaM2 = 2 * Math.PI * Rd * rise * 1e-6;
    }
  } else {
    out.riseMm = 0;
    areaM2 = (Math.PI / 4) * Dr * Dr * 1e-6;
  }

  if (areaM2 !== undefined) {
    out.areaM2 = areaM2;
    out.plateAreaM2 = areaM2 * (1 + lapPct);
    out.volumeM3 = out.plateAreaM2 * roof.thickness * 1e-3;
  }
  return out;
}

/** Line id of a roof part: `<equipmentId>:roof:<part>` (rafters, girders, columns: M6 item 5). */
export function tankRoofLineId(
  equipmentId: string,
  part: 'plate' | 'stiffeners' | 'rafters' | 'girders' | 'columns',
): string {
  return `${equipmentId}:roof:${part}`;
}

const pct = (f: number) => `${fmtSig(f * 100, 4)} %`;
const m = (mm: number) => fmtSig(mm / 1000, 6);

/** The area part of the roof note, recomputable by hand. */
function areaNote(g: TankRoofGeometry, roof: Roof): string {
  const Rr = g.radiusMm;
  if (g.type === 'flat') return `π/4 × ${m(g.edgeDiameterMm)}² = ${fmtSig(g.areaM2!)} m²`;
  if (g.type === 'dome')
    return (
      `dome Rd ${fmtDim(roof.domeRadius!)}, rise ${fmtDim(roof.domeRadius!)} − √(${fmtDim(roof.domeRadius!)}² − ` +
      `${fmtDim(Rr)}²) = ${fmtDim(g.riseMm!)} mm: 2π × ${m(roof.domeRadius!)} × ${m(g.riseMm!)} = ${fmtSig(g.areaM2!)} m²`
    );
  return (
    `slope ${fmtSig(roof.slope!, 6)}, rise ${fmtSig(roof.slope!, 6)} × ${fmtDim(Rr)} = ${fmtDim(g.riseMm!)} mm, ` +
    `slant √(${fmtDim(Rr)}² + ${fmtDim(g.riseMm!)}²) = ${fmtDim(g.slantLengthMm!)} mm: π × ${m(Rr)} × ` +
    `${m(g.slantLengthMm!)} = ${fmtSig(g.areaM2!)} m²`
  );
}

/**
 * Tank roof lines (KERNEL §7.4): `<eq>:roof:plate` (label `Roof plates`, category `pressure`) of one solid `volume`
 * primitive `:plate` (form `plate`, the plate form-default): volumeM3 = developed area × (1 + lap) × t, areaM2 =
 * developed area; and, on a flat roof with `roof.stiffeners`, `<eq>:roof:stiffeners` (label `Roof stiffeners`,
 * category `welded-internal`) of the grid over the inside diameter (`sectionGridItem`). Source `elements`,
 * sourceId the equipment. An input error gives no plate line (the error is on the result).
 */
export function roofItems(ctx: Pick<BuilderContext, 'equipment' | 'settings'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment, settings } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const roof = body.roof;
  const g = tankRoof(body, { lapPct: settings.lapAllowancePct.roof });
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = g.diagnostics.map((d) => ({ ...d, sourceId: equipment.id }));

  if (g.volumeM3 !== undefined && g.areaM2 !== undefined) {
    const id = tankRoofLineId(equipment.id, 'plate');
    const tTop = (g.edgeDiameterMm - body.diameter) / 2;
    const line: LineItem = {
      id,
      source: 'elements',
      sourceId: equipment.id,
      label: 'Roof plates',
      category: 'pressure',
      primitives: [
        {
          id: `${id}:plate`,
          kind: 'volume',
          params: { volumeM3: g.volumeM3, areaM2: g.areaM2 },
          qty: 1,
          form: 'plate',
          note:
            `${TYPE_NAME[g.type]} Ø ${fmtDim(g.edgeDiameterMm)} (ID ${fmtDim(body.diameter)} + 2 × t_top ` +
            `${fmtDim(tTop)}) × t ${fmtDim(g.thicknessMm)} mm: ${areaNote(g, roof)} × (1 + lap ${pct(g.lapPct)})` +
            ` = ${fmtSig(g.plateAreaM2!)} m² × t ${fmtDim(g.thicknessMm)} mm`,
        },
      ],
      flags: {},
    };
    items.push({ line });
  }

  if (roof.type === 'flat' && roof.stiffeners !== undefined) {
    const out = sectionGridItem({
      id: tankRoofLineId(equipment.id, 'stiffeners'),
      label: 'Roof stiffeners',
      sourceId: equipment.id,
      category: 'welded-internal',
      grid: roof.stiffeners,
      diameterMm: body.diameter,
      extent: 'inside diameter, under the roof',
      path: 'body.roof.stiffeners',
    });
    if (out.item) items.push(out.item);
    diagnostics.push(...out.diagnostics);
  }
  return { items, diagnostics };
}

// Tank shell courses (docs/KERNEL.md §7, PRD §10, ADR-0066): one plate line per course with its finished mass
// (mid-surface area × t × ρ) and its ordered mass (whole standard plates around the course). Lengths mm, areas
// m², volumes m³. The builder never weighs: geometry/ does, with the material evaluate/ resolves.
import { fmtDim, fmtSig } from '../../geometry/format';
import type { TankBody } from '../../model/equipment';
import type { Diagnostic, LineItem } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';

/** Relative slack under which a perimeter counts as a whole number of plates (floating-point noise). */
const PLATE_COUNT_EPS = 1e-9;

/**
 * Plates per course (KERNEL §7): ceil(π·Dm / plateLength), with Dm = ID + t the mean diameter, mm. A perimeter
 * within 10⁻⁹ (relative) of a whole number of plates orders exactly that many. Non-positive or non-finite
 * inputs → 0.
 */
export function coursePlateCount(meanDiameterMm: number, plateLengthMm: number): number {
  if (!(meanDiameterMm > 0) || !(plateLengthMm > 0) || !Number.isFinite(meanDiameterMm + plateLengthMm))
    return 0;
  const n = (Math.PI * meanDiameterMm) / plateLengthMm;
  return Math.max(1, Math.ceil(n * (1 - PLATE_COUNT_EPS)));
}

/** One shell course of a tank, as the course table and the BOM show it (KERNEL §7). */
export interface TankCourseGeometry {
  /** 0 = bottom course. */
  index: number;
  heightMm: number;
  thicknessMm: number;
  /** Elevation of the course's bottom and top edge from the top of the bottom plate, mm. */
  bottomMm: number;
  topMm: number;
  /** Dm = ID + t, mm. */
  meanDiameterMm: number;
  /** π·Dm, mm. */
  circumferenceMm: number;
  /** ceil(π·Dm / plateLength). */
  plateCount: number;
  /** Mid-surface area π·Dm·h, m². */
  areaM2: number;
  /** Plate volume π·Dm·h·t, m³ (× ρ = finished kg). */
  volumeM3: number;
  /** Ordered plate area plateCount × plateLength × h, m². */
  orderedAreaM2: number;
  /** Ordered plate volume plateCount × plateLength × h × t, m³ (× ρ = ordered kg). */
  orderedVolumeM3: number;
  materialSpecId?: string | undefined;
}

/**
 * Per-course geometry of a tank body (KERNEL §7), bottom course first: elevations stack from 0 (top of the bottom
 * plate), Dm = ID + t, plates = `coursePlateCount`, finished area/volume and ordered area/volume. Pure; the Tank
 * tab reads plate counts from here instead of computing them.
 */
export function tankCourses(
  body: Pick<TankBody, 'diameter' | 'courses' | 'plateLength'>,
): TankCourseGeometry[] {
  let z = 0;
  return body.courses.map((c, index) => {
    const dm = body.diameter + c.thickness;
    const n = coursePlateCount(dm, body.plateLength);
    const out: TankCourseGeometry = {
      index,
      heightMm: c.height,
      thicknessMm: c.thickness,
      bottomMm: z,
      topMm: z + c.height,
      meanDiameterMm: dm,
      circumferenceMm: Math.PI * dm,
      plateCount: n,
      areaM2: Math.PI * dm * c.height * 1e-6,
      volumeM3: Math.PI * dm * c.height * c.thickness * 1e-9,
      orderedAreaM2: n * body.plateLength * c.height * 1e-6,
      orderedVolumeM3: n * body.plateLength * c.height * c.thickness * 1e-9,
    };
    if (c.materialSpecId !== undefined) out.materialSpecId = c.materialSpecId;
    z += c.height;
    return out;
  });
}

/** Total shell height Σ course heights, mm. */
export function tankShellHeightMm(body: Pick<TankBody, 'courses'>): number {
  return body.courses.reduce((s, c) => s + c.height, 0);
}

/** Line id of course `index` (0 = bottom): `<equipmentId>:course:<index>`. */
export function tankCourseLineId(equipmentId: string, index: number): string {
  return `${equipmentId}:course:${index}`;
}

/**
 * Shell course lines (KERNEL §7): per course, line `<eq>:course:<i>` (source `elements`, sourceId the
 * equipment, category `pressure`, label `Shell course <i+1>`) of one solid `volume` primitive `:plate` (form
 * `plate`, the course material or the plate form-default): volumeM3 = π·Dm·h·t, areaM2 = π·Dm·h, orderedVolumeM3 =
 * plates × plateLength × h × t. The note carries the dimensions, Dm, perimeter and plate count so the basis can be
 * recomputed by hand.
 */
export function courseItems(ctx: Pick<BuilderContext, 'equipment'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const items: BuiltItem[] = tankCourses(body).map((c) => {
    const id = tankCourseLineId(equipment.id, c.index);
    const line: LineItem = {
      id,
      source: 'elements',
      sourceId: equipment.id,
      label: `Shell course ${c.index + 1}`,
      category: 'pressure',
      primitives: [
        {
          id: `${id}:plate`,
          kind: 'volume',
          params: { volumeM3: c.volumeM3, areaM2: c.areaM2, orderedVolumeM3: c.orderedVolumeM3 },
          qty: 1,
          form: 'plate',
          note:
            `course ${c.index + 1} ID ${fmtDim(body.diameter)} × h ${fmtDim(c.heightMm)} × t ${fmtDim(c.thicknessMm)} mm` +
            ` (Dm ${fmtDim(c.meanDiameterMm)}, π·Dm ${fmtSig(c.circumferenceMm, 6)} mm, mid area ${fmtSig(c.areaM2)} m²;` +
            ` ${c.plateCount} ${c.plateCount === 1 ? 'plate' : 'plates'} × ${fmtDim(body.plateLength)} mm)`,
          ...(c.materialSpecId === undefined ? {} : { materialSpecId: c.materialSpecId }),
        },
      ],
      flags: {},
    };
    return { line };
  });
  return { items, diagnostics: [] };
}

/**
 * Shell OD at an elevation, mm (KERNEL §7.2, ADR-0070): ID + 2·t of the course whose band holds `elevationMm`
 * (bottom edge inclusive, measured from the top of the bottom plate); above the shell (roof level) the top
 * course, below it the bottom course. Platforms, the stairway and the roof handrail are sized from it.
 */
export function tankShellOdAtMm(body: Pick<TankBody, 'diameter' | 'courses'>, elevationMm: number): number {
  let z = 0;
  let t = body.courses[0]?.thickness ?? 0;
  for (const c of body.courses) {
    if (elevationMm < z) break;
    t = c.thickness;
    z += c.height;
  }
  return body.diameter + 2 * t;
}

// What a tank hosts (docs/KERNEL.md §7.10, PRD §10, ADR-0076): the surface a nozzle or manway sits on (a shell
// course, the roof or the bottom, from its elevation) and the outside areas insulation covers (shell courses and
// roof). A tank body has no element ids, so the nozzle, insulation and piping builders ask here instead of the
// element stack. Pure; lengths mm, areas m².
import { fmtDim, fmtSig } from '../../geometry/format';
import type { InsulationLayer, TankBody } from '../../model/equipment';
import type { Diagnostic } from '../../model/lines';
import { tankShellHeightMm } from './courses';
import { tankRingAt } from './ring';

/** Surfaces of a tank an insulation layer can cover (`InsulationLayer.tankSurfaces`). */
export type TankSurface = 'shell' | 'roof';

/** Surfaces a layer covers when it names none: shell and roof (PRD §10 "on shell and roof"). */
export const DEFAULT_TANK_SURFACES: readonly TankSurface[] = ['shell', 'roof'];

/** The plate a tank nozzle goes through (KERNEL §7.10). */
export interface TankNozzleHost {
  surface: 'shell' | 'roof' | 'bottom';
  /** Shell only: 0 = bottom course. */
  courseIndex?: number;
  /** Plate thickness the neck passes through and the pad and cut-out take, mm. */
  thicknessMm: number;
  /** The course's material, when it has one (the cut-out's material); roof and bottom use the plate default. */
  materialSpecId?: string;
}

/**
 * The plate a tank nozzle sits on, from its centreline elevation (mm from the top of the bottom plate, the liquid
 * datum; KERNEL §7.10): above the shell (elevation > Σ course heights) the roof plate; below 0 the bottom sketch
 * plate (a drain or sump nozzle); otherwise the course whose band holds it (bottom edge inclusive, a seam goes on
 * the upper course, the top edge on the top course, as `tankRingAt`). No elevation → the bottom course (the caller
 * reports it). Pure.
 */
export function tankNozzleHost(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof' | 'bottom'>,
  elevationMm: number | undefined,
): TankNozzleHost {
  if (elevationMm !== undefined && elevationMm > tankShellHeightMm(body))
    return { surface: 'roof', thicknessMm: body.roof.thickness };
  if (elevationMm !== undefined && elevationMm < 0)
    return { surface: 'bottom', thicknessMm: body.bottom.sketchThickness };
  const ring = tankRingAt(body, elevationMm ?? 0);
  const spec = body.courses[ring.courseIndex]?.materialSpecId;
  return {
    surface: 'shell',
    courseIndex: ring.courseIndex,
    thicknessMm: ring.courseThicknessMm,
    ...(spec === undefined ? {} : { materialSpecId: spec }),
  };
}

/** Text of a nozzle host for the neck's basis: `on shell course 2, t 6`, `on the roof, t 8`. */
export function tankNozzleHostText(host: TankNozzleHost): string {
  if (host.surface === 'shell')
    return `on shell course ${(host.courseIndex ?? 0) + 1}, t ${fmtDim(host.thicknessMm)}`;
  if (host.surface === 'roof') return `on the roof, t ${fmtDim(host.thicknessMm)}`;
  return `through the bottom sketch plate, t ${fmtDim(host.thicknessMm)}`;
}

/** Whether a layer covers a tank surface: `tankSurfaces` ?? shell and roof (element ids do not apply to tanks). */
export function tankLayerCovers(layer: Pick<InsulationLayer, 'tankSurfaces'>, surface: TankSurface): boolean {
  return (layer.tankSurfaces ?? DEFAULT_TANK_SURFACES).includes(surface);
}

/** Insulated areas of a tank (KERNEL §7.10), m², with the note that lets a checker redo them. */
export interface TankInsulationAreas {
  /** Σ π·(ID + 2·t_i + 2·t_ins)·h_i over the courses, m². */
  shellM2: number;
  /** Roof surface grown by t_ins; undefined when the roof geometry is incomplete. */
  roofM2?: number;
  shellNote: string;
  roofNote?: string;
  /** `insulation.tank-roof-unsupported` when the roof has no area (no `sourceId`/`path`; the builder adds them). */
  diagnostics: Diagnostic[];
}

const m = (mm: number) => fmtSig(mm / 1000, 6);

/**
 * Outside areas a tank insulation layer of thickness `tInsMm` covers (KERNEL §7.10). Shell: each course's outside
 * cylinder grown by the insulation, Σ π·(ID + 2·t_i + 2·t_ins)·h_i. Roof: the roof surface over R' = Rr + t_ins
 * (Rr = ID/2 + t_top, the roof edge, so the roof insulation meets the shell's outer face): cone π·R'²·√(1 + slope²)
 * (same slope); dome the cap of radius Rd' = Rd + t_ins over R', 2π·Rd'·(Rd' − √(Rd'² − R'²)); flat π·R'². A cone
 * without a slope or a dome without a usable radius has no roof area (warning; the roof builder reports the input
 * error). With t_ins = 0 the roof area is the roof plate's developed area (ADR-0071). Lengths mm, areas m².
 */
export function tankInsulationAreas(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>,
  tInsMm: number,
): TankInsulationAreas {
  const t = tInsMm;
  let shell = 0;
  const parts: string[] = [];
  for (const c of body.courses) {
    const d = body.diameter + 2 * c.thickness + 2 * t;
    shell += Math.PI * d * c.height * 1e-6;
    parts.push(`π × ${m(d)} × ${m(c.height)}`);
  }
  const out: TankInsulationAreas = {
    shellM2: shell,
    shellNote: `shell ${parts.join(' + ')} = ${fmtSig(shell)} m²`,
    diagnostics: [],
  };

  const roof = body.roof;
  const tTop = body.courses[body.courses.length - 1]?.thickness ?? 0;
  const Rr = body.diameter / 2 + tTop;
  const R = Rr + t;
  if (roof.type === 'flat') {
    out.roofM2 = Math.PI * R * R * 1e-6;
    out.roofNote = `flat roof π × ${m(R)}² = ${fmtSig(out.roofM2)} m²`;
  } else if (roof.type === 'dome') {
    if (roof.domeRadius !== undefined && roof.domeRadius >= Rr) {
      const Rd = roof.domeRadius + t;
      const rise = Rd - Math.sqrt(Rd * Rd - R * R);
      out.roofM2 = 2 * Math.PI * Rd * rise * 1e-6;
      out.roofNote =
        `dome roof Rd ${fmtDim(Rd)} over R ${fmtDim(R)}: rise ${fmtDim(rise)} mm, 2π × ${m(Rd)} × ${m(rise)} = ` +
        `${fmtSig(out.roofM2)} m²`;
    }
  } else if (roof.slope !== undefined) {
    const k = Math.sqrt(1 + roof.slope * roof.slope);
    out.roofM2 = Math.PI * R * R * k * 1e-6;
    out.roofNote = `cone roof π × ${m(R)}² × √(1 + ${fmtSig(roof.slope, 6)}²) = ${fmtSig(out.roofM2)} m²`;
  }
  if (out.roofM2 === undefined) {
    out.diagnostics.push({
      severity: 'warning',
      code: 'insulation.tank-roof-unsupported',
      message: `The roof has no area to insulate (${roof.type === 'dome' ? 'no usable dome radius' : 'no slope'}); the roof is left out of the insulation.`,
    });
  }
  return out;
}

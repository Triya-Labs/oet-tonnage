// Line positions for the centre of gravity (docs/KERNEL.md §16.14, ADR-0111): where each evaluated line's mass sits,
// along the main axis from the body layout datum (KERNEL §16.8; tanks the top of the bottom plate) and across it in
// the nozzle orientation frame. Pure geometry from the equipment rows, the body layout and the line ids the builders
// derive; no weights. A builder may set `ItemPlacement.position` itself, which wins. A line whose place the inputs do
// not give (a loose attachment, a custom lump, a hairpin run) gets none and is left out of the CG.
import { surfaceOfRevolutionCentroid } from '../geometry/centroid';
import { elementDiameters } from './elements';
import { bodyLayout, type BodyLayout } from './layout';
import { vesselJacketGeometry } from './jackets';
import { projectionFor } from './nozzles';
import { sphereLineId, sphereSupportGeometry } from './sphere';
import { tankSketch } from './tank/sketch';
import { tankBottomLineId } from './tank/bottom';
import { tankBottomStiffenerLineId } from './tank/stiffeners';
import { tankCourseLineId } from './tank/courses';
import { tankCurbAngleLineId, tankWindGirderLineId } from './tank/girders';
import { tankRoofHandrailLineId, tankStairsLineId } from './tank/access';
import { tankRoofLineId } from './tank/roof';
import { BUNDLE_LINE } from '../exchanger/hardware';
import { baffleLineId } from '../exchanger/baffles';
import { exchangerSideElements } from '../exchanger/sides';
import { tubeLineId, tubesheetLineId } from '../exchanger/tubes';
import type { Equipment, NozzleRow, TankBody } from '../model/equipment';
import type { LineItem, LinePosition, PrimitiveResult } from '../model/lines';
import type { PartInstance } from '../model/parts';
import type { ProjectSettings } from '../model/settings';
import type { ItemPlacement } from './builders';
import { placedInstance } from './placement';

/** Gives a line its position, or `undefined` when its place is not known. */
export type Positioner = (
  line: Pick<LineItem, 'id' | 'source' | 'sourceId'>,
  placement: ItemPlacement,
  primitives: readonly Pick<PrimitiveResult, 'id' | 'finishedKg'>[],
) => LinePosition | undefined;

/** What the CG needs besides the positions: the body's orientation and, vertical, its lowest point. */
export interface PositionFrame {
  orientation: 'vertical' | 'horizontal';
  /** Vertical bodies: the lowest point the equipment stands on, mm from the datum. */
  baseMm?: number | undefined;
}

const at = (axialMm: number, offset?: readonly [number, number]): LinePosition =>
  offset && (Math.abs(offset[0]) > 1e-9 || Math.abs(offset[1]) > 1e-9)
    ? { axialMm, offsetMm: [offset[0], offset[1]] }
    : { axialMm };

/** Offset of a point at `radiusMm` towards `deg` (0° → [1, 0], 90° → [0, 1]) in the orientation frame. */
function radial(radiusMm: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [radiusMm * Math.cos(a), radiusMm * Math.sin(a)];
}

/**
 * Outside radius of a body layout at axial position `z`, mm (linear along the outline), on `elementId` when given;
 * `undefined` outside every element (KERNEL §16.8).
 */
export function outsideRadiusAtMm(layout: BodyLayout, z: number, elementId?: string): number | undefined {
  for (const e of layout.elements) {
    if (elementId !== undefined && e.elementId !== elementId) continue;
    if (z < e.start - 1e-6 || z > e.end + 1e-6) continue;
    const pts = e.outline;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (z < Math.min(a.z, b.z) - 1e-6 || z > Math.max(a.z, b.z) + 1e-6) continue;
      const span = b.z - a.z;
      return span === 0 ? Math.max(a.r, b.r) : a.r + ((z - a.z) / span) * (b.r - a.r);
    }
  }
  return undefined;
}

/** Number input of a part instance (entered value, else `fallback`). */
const input = (inst: PartInstance, name: string, fallback: number): number => {
  const v = inst.inputValues?.[name];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};

/** Mass-weighted axial position of a line's primitives at `zOf(primitive id)`; equal weights when all are 0 kg. */
function weighted(
  primitives: readonly Pick<PrimitiveResult, 'id' | 'finishedKg'>[],
  zOf: (id: string) => number,
): number | undefined {
  let m = 0;
  let w = 0;
  for (const p of primitives) {
    if (!(p.finishedKg > 0)) continue;
    m += p.finishedKg * zOf(p.id);
    w += p.finishedKg;
  }
  return w > 0 ? m / w : undefined;
}

/**
 * The positioner and frame of one equipment (KERNEL §16.14). Vessels and exchangers: element lines at their
 * element's surface centroid (`surfaceOfRevolutionCentroid` of the layout outline), nozzles at their elevation (else
 * the host element's middle) and, with an orientation, at the shell radius + half the projection towards it; parts
 * at their `elevation`, built-in supports where the sketch draws them (saddles midway between the tangent lines, the
 * outside radius below the axis; legs, base ring and anchor chairs below the bottom tangent line); trays mid-span,
 * packing mid-bed, coils mid-height, platforms at their elevation with a ladder's mass half its height below;
 * insulation and lining at the area-weighted centroid of their elements; exchanger bundle lines along the shell
 * side; jackets mid-band; sphere columns and bracing mid-height from the column bases. Tanks: courses mid-height,
 * bottom plates, curb angle, wind girders, stairs (mid-height), roof plate (surface centroid of the roof profile) and
 * roof structure. Custom bodies have no geometry: no positions, no frame.
 */
export function createPositioner(
  equipment: Equipment,
  settings: ProjectSettings,
): { position: Positioner; frame: PositionFrame } | undefined {
  const body = equipment.body;
  if (body.kind === 'custom') return undefined;
  if (body.kind === 'tank') return tankPositioner(equipment, body, settings);
  const layout = bodyLayout(body, settings);
  const vertical = body.orientation === 'vertical';
  const eq = equipment.id;
  const twoTl = layout.tangentLines.length >= 2;
  const tl0 = twoTl ? layout.tangentLines[0]! : layout.min;
  const tl1 = twoTl ? layout.tangentLines[layout.tangentLines.length - 1]! : layout.max;
  const bottom = bottomTangentMm(body, layout);
  const R = layout.maxRadius;

  const centroids = new Map<string, { z: number; area: number } | undefined>();
  const elementCentroid = (id: string | undefined): { z: number; area: number } | undefined => {
    if (id === undefined) return undefined;
    if (centroids.has(id)) return centroids.get(id);
    const l = layout.elements.find((x) => x.elementId === id);
    let c: { z: number; area: number } | undefined;
    if (l) {
      const s = surfaceOfRevolutionCentroid(l.outline);
      c = s ? { z: s.zMm, area: s.areaMm2 } : { z: (l.start + l.end) / 2, area: 0 };
    }
    centroids.set(id, c);
    return c;
  };
  const elementAt = (id: string | undefined): LinePosition | undefined => {
    const c = elementCentroid(id);
    return c && at(c.z);
  };
  const firstShell = body.elements.find((e) => e.type === 'shell');

  // Exchanger bundle and channel spans (KERNEL §6.6): shell side s0 … s1.
  const fixed = new Map<string, LinePosition>();
  if (body.kind === 'exchanger') {
    const split = exchangerSideElements(body);
    if (split) {
      const s0 = layout.elements[split.shell[0]!]!.start;
      const s1 = layout.elements[split.shell[split.shell.length - 1]!]!.end;
      const mid = (s0 + s1) / 2;
      const span = (idx: readonly number[]): number | undefined =>
        idx.length === 0
          ? undefined
          : (layout.elements[idx[0]!]!.start + layout.elements[idx[idx.length - 1]!]!.end) / 2;
      fixed.set(tubeLineId(eq), at(mid));
      fixed.set(baffleLineId(eq), at(mid));
      for (const k of ['tieRods', 'impingement', 'longitudinalBaffle', 'expansionJoint'] as const)
        fixed.set(`${eq}:${BUNDLE_LINE[k]}`, at(mid));
      for (const k of ['floatingHead', 'backingRing'] as const) fixed.set(`${eq}:${BUNDLE_LINE[k]}`, at(s1));
      fixed.set(`${eq}:${BUNDLE_LINE.partitionPlates}`, at(span(split.front) ?? s0));
      body.tubesheets.forEach((t, i) =>
        fixed.set(tubesheetLineId(eq, i), at(t.type === 'floating' || i > 0 ? s1 : s0)),
      );
    }
  }

  // Storage sphere columns and bracing (KERNEL §4.1): bases H_e below the equator.
  if (body.kind === 'vessel' && body.sphere) {
    const index = body.elements.findIndex((e) => e.type === 'sphere-shell');
    const l = layout.elements[index];
    const e = body.elements[index];
    if (l && e) {
      const { od } = elementDiameters(e);
      const g = sphereSupportGeometry(od, body.sphere);
      const base = (l.start + l.end) / 2 - g.equatorHeightMm;
      fixed.set(sphereLineId(eq, 'columns'), at(base + g.columnLengthMm / 2));
      if (g.bracingHeightMm !== undefined)
        fixed.set(sphereLineId(eq, 'bracing'), at(base + g.bracingHeightMm / 2));
    }
  }

  // Jackets (KERNEL §16.12): every line of a jacket mid-band (from the bottom apex with a jacket head).
  const jackets = new Map<string, LinePosition>();
  if (body.kind === 'vessel') {
    for (const j of body.jackets ?? []) {
      const g = vesselJacketGeometry(body, j, settings).geometry;
      if (!g) continue;
      const from = j.bottomHead ? Math.min(g.band.from, layout.min) : g.band.from;
      jackets.set(j.id, at((from + g.band.to) / 2));
    }
  }

  const supportBottoms: number[] = [];
  const partAt = (instance: PartInstance): LinePosition | undefined => {
    const inst = placedInstance(instance);
    const id = inst.partId;
    if (id === 'builtin.saddle-set') {
      // Two or more saddles stand symmetrically about the middle of the tangent lines (as drawn); one at its elevation.
      const n = Math.max(1, Math.round(input(inst, 'n_saddles', 2)));
      const z = n === 1 && inst.elevation !== undefined ? inst.elevation : (tl0 + tl1) / 2;
      return at(z, vertical ? undefined : [-(outsideRadiusAtMm(layout, z) ?? R), 0]);
    }
    if (id === 'builtin.ring-girder') {
      // Rings, gussets and web from its elevation up h + 2·t_r (ADR-0107, as drawn): half that above it.
      const depth = input(inst, 'h', 300) + 2 * input(inst, 't_r', 20);
      return at((inst.elevation ?? bottom + 0.15 * (tl1 - bottom)) + depth / 2);
    }
    if (inst.elevation !== undefined) return at(inst.elevation);
    if (vertical && id === 'builtin.leg-set') return at(bottom - input(inst, 'L_leg', 1500) / 2);
    if (vertical && id === 'builtin.base-ring') return at(layout.min);
    if (vertical && id === 'builtin.anchor-chairs') return at(layout.min + input(inst, 'h_g', 300) / 2);
    if (vertical && id === 'builtin.skirt-base') return at(layout.min + input(inst, 'h_g', 200) / 2);
    if (vertical && id === 'builtin.support-lugs') return at(bottom + 0.15 * (tl1 - bottom));
    const nozzle = inst.nozzleId && equipment.nozzles.find((n) => n.id === inst.nozzleId);
    if (nozzle) return nozzleAt(nozzle);
    return elementAt(inst.elementId);
  };
  if (vertical) {
    for (const s of equipment.supports) {
      if (s.part.partId === 'builtin.leg-set') supportBottoms.push(bottom - input(s.part, 'L_leg', 1500));
    }
  }

  const nozzleAt = (row: NozzleRow): LinePosition | undefined => {
    const host = body.elements.find((e) => e.id === row.elementId) ?? firstShell;
    const hostL = host && layout.elements.find((l) => l.elementId === host.id);
    const z = row.elevation ?? (hostL ? (hostL.start + hostL.end) / 2 : undefined);
    if (z === undefined) return undefined;
    if (row.orientationDeg === undefined) return at(z);
    const r = outsideRadiusAtMm(layout, z, row.elevation === undefined ? host?.id : undefined) ?? R;
    // On a head apex the nozzle points along the axis: no lateral offset.
    if (r < 0.03 * R) return at(z);
    const L = row.projection ?? projectionFor(settings.projectionTable, row.nps) ?? 0;
    return at(z, radial(r + L / 2, row.orientationDeg));
  };

  // No element ids: every element except skirts and girth flanges (KERNEL §5).
  const covered = body.elements
    .filter((e) => e.type !== 'skirt' && e.type !== 'girth-flange')
    .map((e) => e.id);
  const areaWeighted = (ids: readonly string[]): LinePosition | undefined => {
    let m = 0;
    let w = 0;
    for (const id of ids.length > 0 ? ids : covered) {
      const c = elementCentroid(id);
      if (!c || !(c.area > 0)) continue;
      m += c.area * c.z;
      w += c.area;
    }
    return w > 0 ? at(m / w) : undefined;
  };

  const position: Positioner = (line, placement, primitives) => {
    if (placement.position) return placement.position;
    const f = fixed.get(line.id);
    if (f) return f;
    const sid = line.sourceId;
    const jacket = jackets.get(sid);
    if (jacket && line.id.startsWith(`${sid}:jacket`)) return jacket;
    switch (line.source) {
      case 'elements':
        if (body.elements.some((e) => e.id === sid)) return elementAt(sid);
        break;
      case 'nozzles': {
        const row = equipment.nozzles.find((r) => r.id === sid);
        if (row) return nozzleAt(row);
        break;
      }
      case 'supports': {
        const s = equipment.supports.find((x) => x.id === sid);
        if (s) return partAt(s.part);
        break;
      }
      case 'attachments': {
        const a = equipment.attachments.find((x) => x.id === sid);
        if (a?.part) return partAt(a.part);
        if (a) return undefined;
        break;
      }
      case 'internals': {
        const it = equipment.internals.find((x) => x.id === sid);
        if (!it) break;
        switch (it.kind) {
          case 'trays':
            return at((it.bottomElevation + it.topElevation) / 2);
          case 'packing':
            if (it.bottomElevation === undefined) return elementAt(placement.elementId ?? it.elementId);
            if (line.id === `${it.id}:support-grid`) return at(it.bottomElevation);
            return at(it.bottomElevation + it.bedHeight / 2);
          case 'demister':
            return it.elevation !== undefined
              ? at(it.elevation)
              : elementAt(placement.elementId ?? it.elementId ?? firstShell?.id);
          case 'part':
            return partAt(it.part);
        }
        break;
      }
      case 'platforms': {
        const p = equipment.platforms.find((x) => x.id === sid);
        if (!p || !vertical) return undefined;
        // A ladder (and cage) runs `height` down from the platform: its mass half that below.
        const H = p.ladder?.height ?? 0;
        const z =
          weighted(primitives, (pid) =>
            pid.endsWith(':ladder') || pid.endsWith(':cage') ? p.elevation - H / 2 : p.elevation,
          ) ?? p.elevation;
        return at(z);
      }
      case 'insulation': {
        const layer = equipment.insulation.find((x) => x.id === sid);
        if (layer) return areaWeighted(layer.elementIds);
        break;
      }
      case 'lining': {
        const layer = equipment.lining.find((x) => x.id === sid);
        if (layer) return areaWeighted(layer.elementIds);
        break;
      }
      default:
        break;
    }
    if (placement.elementId !== undefined) return elementAt(placement.elementId);
    if (vertical && placement.levelRangeMm)
      return at((placement.levelRangeMm.from + placement.levelRangeMm.to) / 2);
    return undefined;
  };

  const frame: PositionFrame = { orientation: body.orientation };
  if (vertical) {
    let base = layout.min;
    for (const b of supportBottoms) base = Math.min(base, b);
    if (body.kind === 'vessel' && body.sphere) {
      const index = body.elements.findIndex((e) => e.type === 'sphere-shell');
      const l = layout.elements[index];
      const e = body.elements[index];
      if (l && e) base = Math.min(base, (l.start + l.end) / 2 - body.sphere.equatorHeight);
    }
    frame.baseMm = base;
  }
  return { position, frame };
}

/**
 * Where legs and lugs meet a vertical body (KERNEL §16.14), mm from the datum: the bottom tangent line when the stack
 * starts with a head (the datum, 0), else the start of the first shell (a hopper's cone-to-shell junction), else the
 * bottom of the layout.
 */
export function bottomTangentMm(
  body: { elements: readonly { id: string; type: string }[] },
  layout: BodyLayout,
): number {
  const lead = body.elements.find((e) => e.type !== 'skirt');
  if (lead && lead.type.startsWith('head-')) return 0;
  const shell = body.elements.find((e) => e.type === 'shell');
  const l = shell && layout.elements.find((x) => x.elementId === shell.id);
  return l ? l.start : layout.min;
}

/** Tanks (KERNEL §7.9 geometry): positions from the elevation sketch, datum the top of the bottom plate. */
function tankPositioner(
  equipment: Equipment,
  body: TankBody,
  settings: ProjectSettings,
): { position: Positioner; frame: PositionFrame } {
  const eq = equipment.id;
  const sk = tankSketch(body);
  const H = sk.shellHeightMm;
  const rise = sk.roof.riseMm;
  const fixed = new Map<string, LinePosition>();
  for (const c of sk.courses) fixed.set(tankCourseLineId(eq, c.index), at((c.bottomMm + c.topMm) / 2));
  const bottom = -sk.bottom.sketchThicknessMm / 2;
  for (const part of ['annular', 'sketch', 'upper'] as const)
    fixed.set(tankBottomLineId(eq, part), at(bottom));
  fixed.set(tankBottomStiffenerLineId(eq), at(bottom));
  fixed.set(tankCurbAngleLineId(eq), at(sk.curbAngle?.zMm ?? H));
  for (const g of sk.windGirders) fixed.set(tankWindGirderLineId(eq, g.index), at(g.zMm));
  fixed.set(tankStairsLineId(eq), at((sk.stairs?.heightMm ?? H) / 2));
  fixed.set(tankRoofHandrailLineId(eq), at(H));
  fixed.set(tankRoofLineId(eq, 'plate'), at(surfaceOfRevolutionCentroid(sk.roof.profile)?.zMm ?? H));
  fixed.set(tankRoofLineId(eq, 'stiffeners'), at(H));
  // Rafters and girders under the roof slope, the columns from the bottom up to them (approximately mid-slope).
  fixed.set(tankRoofLineId(eq, 'rafters'), at(H + rise / 2));
  fixed.set(tankRoofLineId(eq, 'girders'), at(H + rise / 2));
  fixed.set(tankRoofLineId(eq, 'columns'), at((H + rise / 2) / 2));

  const shellRadius = (z: number): number | undefined => {
    for (const c of sk.courses) if (z >= c.bottomMm && z <= c.topMm) return c.outerRadiusMm;
    return undefined;
  };
  const position: Positioner = (line, placement) => {
    if (placement.position) return placement.position;
    const f = fixed.get(line.id);
    if (f) return f;
    const sid = line.sourceId;
    switch (line.source) {
      case 'nozzles': {
        const row = equipment.nozzles.find((r) => r.id === sid);
        if (!row) break;
        // No elevation: taken on the bottom course (KERNEL §7.10), drawn at its middle.
        const z = row.elevation ?? (sk.courses[0] ? (sk.courses[0].bottomMm + sk.courses[0].topMm) / 2 : 0);
        const r = shellRadius(z);
        if (row.orientationDeg === undefined || r === undefined) return at(z);
        const L = row.projection ?? projectionFor(settings.projectionTable, row.nps) ?? 0;
        return at(z, radial(r + L / 2, row.orientationDeg));
      }
      case 'insulation': {
        const layer = equipment.insulation.find((x) => x.id === sid);
        if (!layer) break;
        // Shell (π·D·H at H/2) and roof (its surface at the roof centroid), by area.
        const surfaces = layer.tankSurfaces ?? ['shell', 'roof'];
        const roof = surfaceOfRevolutionCentroid(sk.roof.profile);
        let m = 0;
        let w = 0;
        if (surfaces.includes('shell')) {
          const a = 2 * Math.PI * (sk.courses[0]?.outerRadiusMm ?? 0) * H;
          m += a * (H / 2);
          w += a;
        }
        if (surfaces.includes('roof') && roof) {
          m += roof.areaMm2 * roof.zMm;
          w += roof.areaMm2;
        }
        return w > 0 ? at(m / w) : undefined;
      }
      case 'internals': {
        const it = equipment.internals.find((x) => x.id === sid);
        const z = it?.kind === 'part' ? placedInstance(it.part).elevation : undefined;
        if (z !== undefined) return at(z);
        break;
      }
      case 'supports':
      case 'attachments': {
        const own =
          line.source === 'supports'
            ? equipment.supports.find((x) => x.id === sid)?.part
            : equipment.attachments.find((x) => x.id === sid)?.part;
        const inst = own && placedInstance(own);
        if (inst?.elevation !== undefined) return at(inst.elevation);
        return undefined;
      }
      case 'platforms': {
        const p = equipment.platforms.find((x) => x.id === sid);
        if (p) return at(p.elevation);
        break;
      }
      default:
        break;
    }
    if (placement.levelRangeMm) return at((placement.levelRangeMm.from + placement.levelRangeMm.to) / 2);
    return undefined;
  };
  return { position, frame: { orientation: 'vertical', baseMm: bottom * 2 } };
}

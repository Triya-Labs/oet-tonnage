// Tank curb angle and wind girders (docs/KERNEL.md §7.3, PRD §10, ADR-0069): a ring of the entered section
// rolled round the shell outside diameter at its elevation (section kg/m × π·OD), plus any built-up primitives
// the user entered for a wind girder. A wind girder with neither gets the IS 803 default (girder-defaults.ts,
// ADR-0074). The builder never weighs: geometry/ does, with the section row datasets/ resolves.
import { fmtDim, fmtSig } from '../../geometry/format';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { tankShellHeightMm } from './courses';
import { tankDefaultWindGirder } from './girder-defaults';
import { tankRingAt, type TankRingGeometry } from './ring';

/** Line id of the curb angle: `<equipmentId>:curb-angle`. */
export function tankCurbAngleLineId(equipmentId: string): string {
  return `${equipmentId}:curb-angle`;
}

/** Line id of wind girder `index` (entered order): `<equipmentId>:wind-girder:<index>`. */
export function tankWindGirderLineId(equipmentId: string, index: number): string {
  return `${equipmentId}:wind-girder:${index}`;
}

function sectionRing(
  lineId: string,
  designation: string,
  ring: TankRingGeometry,
  what: string,
  elevationMm?: number,
): Primitive {
  const at = elevationMm === undefined ? '' : `at ${fmtDim(elevationMm)} mm `;
  return {
    id: `${lineId}:section`,
    kind: 'section',
    params: { designation, L: ring.lengthMm },
    qty: 1,
    form: 'section',
    note:
      `${what} ${designation} ${at}on course ${ring.courseIndex + 1} OD ${fmtDim(ring.outsideDiameterMm)} mm` +
      ` (ID ${fmtDim(ring.outsideDiameterMm - 2 * ring.courseThicknessMm)} + 2 × t ${fmtDim(ring.courseThicknessMm)}): L = π × ${fmtDim(ring.outsideDiameterMm)}` +
      ` = ${fmtSig(ring.lengthMm, 6)} mm`,
  };
}

function ringLine(id: string, equipmentId: string, label: string, primitives: Primitive[]): LineItem {
  return {
    id,
    source: 'elements',
    sourceId: equipmentId,
    label,
    category: 'welded-external',
    primitives,
    flags: {},
  };
}

/**
 * Curb angle and wind girder lines (KERNEL §7.3), after the courses: line `<eq>:curb-angle` (label `Curb angle`)
 * with one `section` primitive `:section` (designation = `curbAngle.sectionId`, L = π × top-course OD); per wind
 * girder line `<eq>:wind-girder:<i>` (label `Wind girder <i+1>`) with that section ring at the girder's elevation
 * when `sectionId` is given, plus each built-up primitive as `:built-up:<id>` unchanged. All `welded-external`,
 * source `elements`, sourceId the equipment. A girder with neither gets the IS 803 default
 * (`tankDefaultWindGirder`: members × section ring, the rule and Table 7 rows cited); no default fits →
 * `tank.girder-default-none`, the datasets not loaded → `tank.girder-size-missing` (warnings, no line). Above the top of the shell → `tank.girder-above-shell` (warning, weighed on the top
 * course). A designation with no section row is geometry's `geometry.dataset-missing` on the line.
 */
export function girderItems(ctx: Pick<BuilderContext, 'equipment' | 'datasets'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank') return { items: [], diagnostics: [] };
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];

  if (body.curbAngle !== undefined) {
    const id = tankCurbAngleLineId(equipment.id);
    const ring = tankRingAt(body, tankShellHeightMm(body));
    items.push({
      line: ringLine(id, equipment.id, 'Curb angle', [
        sectionRing(id, body.curbAngle.sectionId, ring, 'curb angle'),
      ]),
    });
  }

  body.windGirders.forEach((g, i) => {
    const path = `body.windGirders.${i}`;
    const builtUp = g.builtUp ?? [];
    const id = tankWindGirderLineId(equipment.id, i);
    const ring = tankRingAt(body, g.elevation);
    const primitives: Primitive[] = [];
    let provenance: Record<string, readonly Provenance[]> | undefined;
    if (g.sectionId !== undefined)
      primitives.push(sectionRing(id, g.sectionId, ring, `wind girder ${i + 1}`, g.elevation));
    else if (builtUp.length === 0) {
      const d = tankDefaultWindGirder(body, g.elevation, ctx.datasets);
      if (!d.choice) {
        if (d.diagnostics.some((x) => x.code === 'tank.girder-default-unavailable'))
          diagnostics.push({
            severity: 'warning',
            code: 'tank.girder-size-missing',
            message:
              `Wind girder ${i + 1} has no section and no built-up parts, and no IS 803 default is loaded` +
              ' (rules.tank, preset.wind-girder); enter a section or built-up plates.',
            sourceId: equipment.id,
            path,
          });
        else for (const x of d.diagnostics) diagnostics.push({ ...x, sourceId: equipment.id, path });
        return;
      }
      for (const x of d.diagnostics) diagnostics.push({ ...x, sourceId: equipment.id, path });
      const c = d.choice;
      const p = sectionRing(id, c.designation, ring, `wind girder ${i + 1}`, g.elevation);
      p.qty = c.count;
      p.note =
        `default IS 803 Table 7 detail ${c.detail} (${c.detailName.toLowerCase()}), ${c.count} × ${c.designation}: ` +
        `Z ${fmtSig(c.zCm3)} cm³ (${c.shellColumn === 'zCm3Shell5' ? '5' : '6'} mm shell) ≥ ${fmtSig(c.coefficient)} × ` +
        `${fmtSig(body.diameter / 1000)}² × ${fmtSig(tankShellHeightMm(body) / 1000)} = ${fmtSig(c.requiredZCm3)} cm³ required; ` +
        p.note!;
      primitives.push(p);
      provenance = { [p.id]: c.provenance };
    }
    if (ring.aboveShell)
      diagnostics.push({
        severity: 'warning',
        code: 'tank.girder-above-shell',
        message:
          `Wind girder ${i + 1} at ${fmtDim(g.elevation)} mm is above the top of the shell` +
          ` (${fmtDim(tankShellHeightMm(body))} mm); weighed on the top course.`,
        sourceId: equipment.id,
        path: `${path}.elevation`,
      });
    for (const p of builtUp) primitives.push({ ...p, id: `${id}:built-up:${p.id}` });
    const line = ringLine(id, equipment.id, `Wind girder ${i + 1}`, primitives);
    items.push(provenance ? { line, provenance } : { line });
  });

  return { items, diagnostics };
}

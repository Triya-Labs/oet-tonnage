// Jackets in the elevation sketch (UI-DESIGN §4 Sketch, ADR-0086): each jacket's outside drawn as an open dashed line
// on both sides of the axis, from the kernel's jacket geometry (`vesselJacketGeometry`, KERNEL §16.12): a conventional
// jacket's head (the kernel's dish outline at its tangent line), shell and closure rings; a dimple or limpet jacket as
// a line at the vessel OD + channel depth over its band. A drawing aid only: nothing is weighed here.
import {
  dishOutline,
  vesselJacketGeometry,
  type OutlinePoint,
  type ProjectSettings,
  type VesselBody,
} from '@oet/tonnage-core';

export interface JacketMark {
  jacketId: string;
  /** Open SVG path of the jacket's outside on both sides of the axis. */
  d: string;
}

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;

function side(points: readonly OutlinePoint[], s: 1 | -1, vertical: boolean): string {
  return (
    'M' +
    points
      .map((p) => {
        const [x, y] = vertical ? [s * p.r, -p.z] : [p.z, -s * p.r];
        return `${r1(x)} ${r1(y)}`;
      })
      .join(' L')
  );
}

/** The jackets of a vessel body to draw; a jacket the kernel cannot place (band errors) is left out. */
export function jacketMarks(
  body: Pick<VesselBody, 'orientation' | 'elements' | 'jackets'>,
  settings: Pick<ProjectSettings, 'plateSeriesMm'>,
): JacketMark[] {
  const vertical = body.orientation === 'vertical';
  const out: JacketMark[] = [];
  for (const j of body.jackets ?? []) {
    const g = vesselJacketGeometry(body, j, settings).geometry;
    if (!g) continue;
    const rv = g.hostOdMm / 2;
    let pts: OutlinePoint[];
    if (g.shell) {
      const ro = g.shell.idMm / 2 + g.shell.thicknessMm;
      pts = [];
      if (g.head)
        pts.push(...dishOutline(g.head.geometry).map((p) => ({ z: p.z + g.head!.tangentMm, r: p.r })));
      else pts.push({ z: g.shell.fromMm, r: rv }, { z: g.shell.fromMm, r: ro });
      pts.push({ z: g.shell.toMm, r: ro }, { z: g.shell.toMm, r: rv });
    } else {
      const ro = rv + Math.max(j.gap ?? 0, 0.004 * g.hostOdMm);
      pts = [
        { z: g.band.from, r: rv },
        { z: g.band.from, r: ro },
        { z: g.band.to, r: ro },
        { z: g.band.to, r: rv },
      ];
    }
    out.push({ jacketId: j.id, d: `${side(pts, 1, vertical)} ${side(pts, -1, vertical)}` });
  }
  return out;
}

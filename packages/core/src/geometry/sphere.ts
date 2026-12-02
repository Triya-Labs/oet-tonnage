// Liquid volume of a whole sphere (docs/KERNEL.md §2.2, ADR-0082): the inside space of a `sphere-shell` element
// as a compartment, full and to a level. Lengths mm, volumes m³.
import { levelAxisCentroidMm } from './centroid';
import type { VesselCompartment } from './heads';

const PI = Math.PI;
const MM3 = 1e-9;

/**
 * Inside volume of a sphere of inside diameter `insideDiameterMm` below a level `yMm` measured from its lowest
 * inside point, m³ (KERNEL §2.2): the cap π·y²·(3r − y)/3 with r = D/2, clamped to 0 … D (full: π·D³/6).
 */
export function sphereVolumeBelowM3(insideDiameterMm: number, yMm: number): number {
  const D = insideDiameterMm;
  if (!(D > 0) || !(yMm > 0)) return 0;
  const y = Math.min(yMm, D);
  return ((PI * y * y * (3 * (D / 2) - y)) / 3) * MM3;
}

/**
 * The liquid compartment of a sphere (KERNEL §2.2, ADR-0082). `bottomMm` is the level of the lowest inside point
 * in the caller's datum (a vertical vessel stack: the element's start + t, so levels are elevations of the body
 * layout, KERNEL §16.8; horizontal: 0, levels from the bottom of the inside diameter as for any horizontal
 * vessel). Levels `bottomMm` … `bottomMm + D`; full volume π·D³/6. `undefined` for D ≤ 0 or non-finite input.
 */
export function sphereCompartment(
  insideDiameterMm: number,
  bottomMm = 0,
  label = 'sphere',
): VesselCompartment | undefined {
  const D = insideDiameterMm;
  if (!(D > 0) || !Number.isFinite(D) || !Number.isFinite(bottomMm)) return undefined;
  return {
    label,
    fullVolumeM3: (PI * D * D * D * MM3) / 6,
    levelRangeMm: { min: bottomMm, max: bottomMm + D },
    volumeAtLevelM3: (levelMm) => sphereVolumeBelowM3(D, levelMm - bottomMm),
    // Along the level axis (KERNEL §16.14); a sphere has no other offset in the stack's coordinate.
    centroidAtLevelMm: (levelMm) => {
      const y = Math.min(levelMm, bottomMm + D);
      const axialMm = levelAxisCentroidMm((h) => sphereVolumeBelowM3(D, h - bottomMm), bottomMm, y);
      return axialMm === undefined ? undefined : { axialMm, upMm: 0 };
    },
  };
}

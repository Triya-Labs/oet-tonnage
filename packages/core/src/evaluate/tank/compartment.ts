// Tank liquid compartment (docs/KERNEL.md §7.1, §7.8, §8.1, ADR-0066, ADR-0075): a vertical cylinder of the inside
// diameter from the top of the bottom plate (level 0) to the top of the shell, and above it the roof space under a
// cone or dome roof. A full fill (design level not given, a full hydrotest) stops at the top of the shell (PRD §10:
// "hydrotest to top of shell or a stated level"); a stated level may rise into the roof space up to the apex.
import type { Compartment } from '../../buckets/liquids';
import { levelAxisCentroidMm } from '../../geometry/centroid';
import type { TankBody } from '../../model/equipment';
import { tankShellHeightMm } from './courses';
import { tankRoof } from './roof';

/** The space inside the shell under the roof, above the top of the shell (KERNEL §7.8). */
export interface TankRoofSpace {
  /** Apex over the roof edge, mm (`tankRoof`): cone slope·Rr, dome Rd − √(Rd² − Rr²), flat 0. */
  riseMm: number;
  /** Whole roof space over the inside diameter, m³. */
  volumeM3: number;
  /** Roof space below `y` mm above the top of the shell, m³ (0 at y ≤ 0, the whole space at y ≥ rise). */
  volumeBelowM3: (yMm: number) => number;
}

/**
 * The roof space of a tank (KERNEL §7.8), pure. The roof surface is the one `tankRoof` weighs (edge radius
 * Rr = ID/2 + t_top over the outside of the top course); inside the shell (r ≤ a = ID/2) its height over the top of
 * the shell is f(r): cone slope·(Rr − r), dome √(Rd² − r²) − √(Rd² − Rr²), flat 0. Plate thickness is not deducted.
 * Below y: for y ≤ f(a) a disc π·a²·y; above, the whole space less the solid of the roof above level y, which lies
 * inside the shell: cone π/3·r_y²·(rise − y) with r_y = (rise − y)/slope; dome the cap π·h²·(3Rd − h)/3,
 * h = rise − y. Whole space = π·a²·f(a) + that solid at y = f(a). `undefined` when the roof has no rise
 * (a cone without a slope, a dome without a radius or with Rd < Rr; the roof builder reports these). mm → m³ × 10⁻⁹.
 */
export function tankRoofSpace(
  body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>,
): TankRoofSpace | undefined {
  const g = tankRoof(body, { lapPct: 0 });
  const rise = g.riseMm;
  if (rise === undefined || g.areaM2 === undefined) return undefined;
  const a = body.diameter / 2;
  const Rr = g.radiusMm;
  const roof = body.roof;
  let edge = 0;
  let above: (y: number) => number = () => 0;
  if ((roof.type === 'cone-self' || roof.type === 'cone-supported') && roof.slope !== undefined) {
    const s = roof.slope;
    edge = s * (Rr - a);
    above = (y) => {
      const ry = (rise - y) / s;
      return (Math.PI / 3) * ry * ry * (rise - y);
    };
  } else if (roof.type === 'dome' && roof.domeRadius !== undefined) {
    const Rd = roof.domeRadius;
    edge = Math.sqrt(Rd * Rd - a * a) - (Rd - rise);
    above = (y) => {
      const h = rise - y;
      return (Math.PI * h * h * (3 * Rd - h)) / 3;
    };
  }
  if (rise <= 0) return { riseMm: rise, volumeM3: 0, volumeBelowM3: () => 0 };
  const disc = Math.PI * a * a;
  const totalMm3 = disc * edge + above(edge);
  const below = (y: number): number => {
    if (y <= 0) return 0;
    if (y >= rise) return totalMm3;
    if (y <= edge) return disc * y;
    return totalMm3 - above(y);
  };
  return { riseMm: rise, volumeM3: totalMm3 * 1e-9, volumeBelowM3: (y) => below(y) * 1e-9 };
}

/**
 * The tank's inside space (KERNEL §7.1, §7.8): levels 0 … H mm from the top of the bottom plate (H = Σ course
 * heights; `levelPct` spans these); full = π/4·D²·H m³ with D the inside diameter, the volume of a full fill, which
 * stops at the top of the shell (`fullLevelMm` = H: items reaching above it displace their part below H). Below a
 * level h ≤ H: π/4·D²·h; above, a stated level rises into the roof space (`tankRoofSpace`) up to the apex
 * (`maxLevelMm` = H + rise; H for a flat roof or a roof input error). mm → m³ × 10⁻⁹.
 */
export function tankCompartment(body: Pick<TankBody, 'diameter' | 'courses' | 'roof'>): Compartment {
  const H = tankShellHeightMm(body);
  const perMm = (Math.PI / 4) * body.diameter * body.diameter * 1e-9;
  const roof = tankRoofSpace(body);
  const full = perMm * H;
  const volume = (h: number): number =>
    h <= H ? perMm * Math.max(h, 0) : full + (roof?.volumeBelowM3(h - H) ?? 0);
  return {
    label: 'tank',
    fullVolumeM3: full,
    levelRangeMm: { min: 0, max: H },
    fullLevelMm: H,
    maxLevelMm: H + (roof?.riseMm ?? 0),
    volumeAtLevelM3: volume,
    // The fill's centroid along the axis (KERNEL §16.14): h/2 below the shell top, the roof space by parts above it.
    centroidMm: (h) => {
      const axialMm = h <= H ? (h > 0 ? h / 2 : undefined) : levelAxisCentroidMm(volume, 0, h);
      return axialMm === undefined ? undefined : { axialMm };
    },
  };
}

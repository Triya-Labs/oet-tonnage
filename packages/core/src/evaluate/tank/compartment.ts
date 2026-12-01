// Tank liquid compartment (docs/KERNEL.md §7, §8.1, ADR-0066): a vertical cylinder of the inside diameter from
// the top of the bottom plate (level 0) to the top of the shell. The roof space is not liquid volume: the design
// liquid level and the hydrotest ("to top of shell or a stated level", PRD §10) both stay within the shell.
import type { Compartment } from '../../buckets/liquids';
import type { TankBody } from '../../model/equipment';
import { tankShellHeightMm } from './courses';

/**
 * The tank's inside space (KERNEL §7): full = π/4·D²·H m³ with D the inside diameter and H = Σ course heights
 * (mm → m³ × 10⁻⁹); levels 0 … H mm from the top of the bottom plate; volume below a level h = π/4·D²·h.
 */
export function tankCompartment(body: Pick<TankBody, 'diameter' | 'courses'>): Compartment {
  const H = tankShellHeightMm(body);
  const perMm = (Math.PI / 4) * body.diameter * body.diameter * 1e-9;
  return {
    label: 'tank shell',
    fullVolumeM3: perMm * H,
    levelRangeMm: { min: 0, max: H },
    volumeAtLevelM3: (h) => perMm * Math.min(Math.max(h, 0), H),
  };
}

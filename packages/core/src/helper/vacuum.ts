// Preliminary thickness for full vacuum (docs/KERNEL.md §20.4, ADR-0143): the plate at which a cylinder or a dished head
// stands three times the atmosphere before it buckles. Closed formulas for elastic buckling, no chart. Lengths mm,
// pressures MPa. Pure.

/** Outside pressure of full vacuum, MPa. */
export const FULL_VACUUM_MPA = 0.101325;
/** Factor between the calculated collapse pressure of a cylinder and the allowed outside pressure. */
export const VACUUM_FACTOR = 3;
/**
 * Elastic modulus, MPa, for every steel up to `VACUUM_MAX_TEMP_C`: the lowest of the carbon, Cr-Mo and austenitic
 * steel values at 316 °C (25.3 × 10⁶ psi), so on the safe side below that.
 */
export const VACUUM_E_MPA = 174000;
export const VACUUM_MAX_TEMP_C = 315;
const POISSON = 0.3;

/**
 * Collapse pressure of a cylinder without stiffening rings, MPa (KERNEL §20.4): the larger of the short-cylinder formula
 * of Windenburg and Trilling, 2.42·E/(1 − ν²)^(3/4)·(t/D)^2.5 / (L/D − 0.45·√(t/D)), and the value of a cylinder without
 * end, 2·E/(1 − ν²)·(t/D)³. D outside diameter, L length between the supports, t without corrosion allowance.
 */
export function cylinderCollapseMPa(o: {
  outsideDiameterMm: number;
  lengthMm: number;
  thicknessMm: number;
  modulusMPa: number;
}): number {
  const s = o.thicknessMm / o.outsideDiameterMm;
  const k = 1 - POISSON ** 2;
  const endless = ((2 * o.modulusMPa) / k) * s ** 3;
  const free = o.lengthMm / o.outsideDiameterMm - 0.45 * Math.sqrt(s);
  if (!(free > 0)) return Infinity;
  return Math.max(endless, ((2.42 * o.modulusMPa) / k ** 0.75) * (s ** 2.5 / free));
}

/**
 * Smallest thickness, mm, corrosion allowance included, at which a cylinder of inside diameter `insideDiameterMm`
 * allows `pressureMPa` outside: collapse pressure ÷ 3. Found by halving; the allowance is outside metal that is lost.
 */
export function vacuumCylinderMm(o: {
  insideDiameterMm: number;
  lengthMm: number;
  corrosionAllowanceMm: number;
  pressureMPa?: number;
  modulusMPa?: number;
}): number {
  const P = (o.pressureMPa ?? FULL_VACUUM_MPA) * VACUUM_FACTOR;
  const stands = (t: number) =>
    cylinderCollapseMPa({
      outsideDiameterMm: o.insideDiameterMm + 2 * (t + o.corrosionAllowanceMm),
      lengthMm: o.lengthMm,
      thicknessMm: t,
      modulusMPa: o.modulusMPa ?? VACUUM_E_MPA,
    }) >= P;
  let low = 0;
  let high = o.insideDiameterMm / 10;
  for (let i = 0; i < 60; i++) {
    const t = (low + high) / 2;
    if (stands(t)) high = t;
    else low = t;
  }
  return high + o.corrosionAllowanceMm;
}

/**
 * Smallest thickness, mm, corrosion allowance included, of a dished head or sphere under outside pressure:
 * P = 0.0625·E/(R/t)² → t = R·√(P/(0.0625·E)). R is the outside radius of the sphere it is taken as: hemispherical and
 * sphere Do/2, 2:1 ellipsoidal 0.9·Do, torispherical the outside crown radius.
 */
export function vacuumHeadMm(o: {
  outsideRadiusMm: number;
  corrosionAllowanceMm: number;
  pressureMPa?: number;
  modulusMPa?: number;
}): number {
  const P = o.pressureMPa ?? FULL_VACUUM_MPA;
  return (
    o.outsideRadiusMm * Math.sqrt(P / (0.0625 * (o.modulusMPa ?? VACUUM_E_MPA))) + o.corrosionAllowanceMm
  );
}

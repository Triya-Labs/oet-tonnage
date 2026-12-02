// Hairpin / double-pipe sides (docs/KERNEL.md §16.13, ADR-0087, PRD §9.6–§9.7). A hairpin is a template over the
// piping list: its weight is the piping builder's runs (inner pipe, outer pipe, return bends, closures, flanges) and
// its two fluid spaces are the bores of the runs that name a `side` — the tube side inside the inner pipe, the shell
// side in the annulus between the outer pipe's bore and the inner pipe's OD. Pure: volumes only, no weights. Lengths
// mm, volumes m³.
import type { Compartment, CompartmentQuery, LiquidSide } from '../buckets/liquids';
import type { DatasetResolver } from '../datasets/resolve';
import type { Equipment, FittingKind } from '../model/equipment';
import type { Diagnostic } from '../model/lines';
import { runAnnulus } from './piping';

/**
 * Steel density the pipe and fitting catalogues are printed at, kg/m³: B36.10M plain-end mass 0.0246615·(OD − t)·t
 * kg/m (mm) = π·ρ·1e-6·(OD − t)·t → ρ = 0.0246615 / (π·1e-6) = 7850.0 (KERNEL §1 "Pipe/tube kg/m").
 */
export const CATALOGUE_STEEL_DENSITY_KG_M3 = 7850;

/**
 * Fittings whose bore the side volumes count (bends with the pipe's wall all round). Tees, caps, reducers and flanges
 * hold little and are left out (KERNEL §16.13).
 */
export const HAIRPIN_BORE_FITTINGS: readonly FittingKind[] = ['elbow90', 'elbow45', 'returnBend'];

/** One side's fluid space, built from the runs that name it. */
export interface HairpinSide {
  side: LiquidSide;
  /** m³ */
  volumeM3: number;
  /** Largest bore ID among the side's runs, mm: the top of its level range. */
  boreMm: number;
}

/**
 * The fluid spaces of a hairpin (KERNEL §16.13, ADR-0087), per side, from every `run` with a `side`:
 * - fluid area A_f = π/4·ID² (ID = OD − 2·wall of the run's pipe row), or the annulus π/4·(ID² − OD_in²) when the
 *   run's `annulusOf` names a valid inner run (`runAnnulus`; an invalid one adds nothing, the piping builder reports
 *   it);
 * - pipe: A_f × length;
 * - each bend in `HAIRPIN_BORE_FITTINGS`: its catalogue mass m over the catalogue steel density gives its metal
 *   volume, and a bend with the pipe's wall holds A_f / A_metal of that, A_metal = π/4·(OD² − ID²):
 *   V = count · m / 7850 · A_f / A_metal (no centreline dimension needed).
 * A run without a pipe row adds nothing (the piping builder reports it); a missing fitting row adds nothing.
 * Returns only the sides that have a run.
 */
export function hairpinSides(
  equipment: Pick<Equipment, 'piping'>,
  datasets: Pick<DatasetResolver, 'pipe' | 'fitting'>,
): HairpinSide[] {
  const out = new Map<LiquidSide, HairpinSide>();
  for (const it of equipment.piping) {
    if (it.kind !== 'run' || it.side === undefined) continue;
    const side = out.get(it.side) ?? { side: it.side, volumeM3: 0, boreMm: 0 };
    out.set(it.side, side);
    const row = datasets.pipe(it.nps, it.schedule);
    if (!row.ok) continue;
    const { od, wall } = row.value;
    const id = od - 2 * wall;
    if (!(id > 0)) continue;
    const annulus = runAnnulus(it, equipment.piping, datasets, id);
    if (annulus && !annulus.ok) continue;
    const innerOd = annulus?.ok ? annulus.innerOd : 0;
    const fluidMm2 = (id * id - innerOd * innerOd) * (Math.PI / 4);
    const metalMm2 = (od * od - id * id) * (Math.PI / 4);
    side.boreMm = Math.max(side.boreMm, id);
    side.volumeM3 += (fluidMm2 * it.length) / 1e9;
    for (const kind of HAIRPIN_BORE_FITTINGS) {
      const count = it.fittings?.[kind];
      if (!count) continue;
      const f = datasets.fitting(kind, it.nps, it.schedule);
      if (!f.ok) continue;
      side.volumeM3 += ((count * f.value.kg) / CATALOGUE_STEEL_DENSITY_KG_M3) * (fluidMm2 / metalMm2);
    }
  }
  return [...out.values()].filter((s) => s.boreMm > 0);
}

/**
 * Compartment of one hairpin side (KERNEL §16.13): full = the side volume; a level fills it linearly over
 * 0 … the side's largest bore ID (a pipe circuit runs full; a stated level is read as that share).
 */
export function hairpinCompartment(s: HairpinSide): Compartment {
  return {
    label: `${s.side} side`,
    fullVolumeM3: s.volumeM3,
    levelRangeMm: { min: 0, max: s.boreMm },
    volumeAtLevelM3: (levelMm) => s.volumeM3 * Math.min(1, Math.max(0, levelMm / s.boreMm)),
  };
}

/**
 * What the body builder hands evaluate/ for a hairpin with a vessel body (ADR-0087): a compartment per side present,
 * `testSides` in shell → tube order, and an info when elements exist (they are weighed but hold no fluid).
 */
export function hairpinBodyLiquids(
  equipment: Equipment,
  datasets: Pick<DatasetResolver, 'pipe' | 'fitting'>,
): {
  compartments?: (q: CompartmentQuery) => Compartment | undefined;
  testSides?: readonly LiquidSide[];
  diagnostics: Diagnostic[];
} {
  const diagnostics: Diagnostic[] = [];
  if (equipment.body.kind === 'vessel' && equipment.body.elements.length > 0) {
    diagnostics.push({
      severity: 'info',
      code: 'hairpin.elements-no-liquid',
      message:
        'A hairpin holds its fluids in the piping runs that name a side; its elements are weighed but hold no liquid or test water.',
      sourceId: equipment.id,
      path: 'body.elements',
    });
  }
  const sides = hairpinSides(equipment, datasets);
  if (sides.length === 0) return { diagnostics };
  const bySide = new Map(sides.map((s) => [s.side, hairpinCompartment(s)]));
  const testSides = (['shell', 'tube'] as const).filter((s) => bySide.has(s));
  return {
    compartments: (q) => (q.elementId !== undefined ? undefined : bySide.get(q.side ?? 'shell')),
    testSides,
    diagnostics,
  };
}

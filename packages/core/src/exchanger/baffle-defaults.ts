// Baffle product defaults (docs/KERNEL.md §6.4, ADR-0060), in their own module so the tube count (§6.2) can read
// the NTIW cut without importing the baffle builder (which imports the tube count).

/** Product defaults (ADR-0060, under review in a `needs-human` issue). Not persisted fields. */
export const DEFAULT_BAFFLES = Object.freeze({
  /** Diametral clearance between the baffle edge and the shell ID, mm: baffle Ø = shell ID − this. */
  shellClearanceMm: 5,
  /** Diametral clearance of a baffle tube hole over the tube OD, mm: hole Ø = tube OD + this. */
  holeClearanceMm: 0.8,
  /** Cut when none is entered: single-segmental and NTIW (fraction of shell ID). */
  cutPct: 0.25,
  /** Cut when none is entered: double-segmental (each outer window, fraction of shell ID). */
  doubleCutPct: 0.2,
  /** Rod baffles: radial width of the ring the rods are welded to, as a share of the shell ID, and the least width, mm. */
  rodRingPct: 0.03,
  rodRingMinMm: 25,
});

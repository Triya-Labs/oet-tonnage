import { useEffect, useRef, useState } from 'react';
import type { RoundingTable, UnitSystem } from '@oet/tonnage-core';
import { prefersReducedMotion, tokenMs, userHasActed } from '../motion/motion';
import { deltaChip, type DeltaChip } from './delta';

export interface ShownDelta extends DeltaChip {
  /** Changes with every edit, so the chip re-mounts and its entrance replays. */
  seq: number;
}

/**
 * The delta chip of the weight schedule (UI-DESIGN §3): after an edit that changes the equipment's fabrication
 * total, the signed change shows for `--dur-delta` (2 s); under reduced motion it stays until the next edit.
 * Opening or switching equipment, the first result and anything before the person's first key or click show none.
 */
export function useFabricationDelta(
  equipmentId: string | undefined,
  fabricationKg: number | undefined,
  unitSystem: UnitSystem,
  rounding: RoundingTable | undefined,
): ShownDelta | null {
  const prev = useRef<{ id: string | undefined; kg: number | undefined }>({
    id: equipmentId,
    kg: fabricationKg,
  });
  const seq = useRef(0);
  const [shown, setShown] = useState<ShownDelta | null>(null);

  useEffect(() => {
    const before = prev.current;
    if (before.id !== equipmentId) {
      prev.current = { id: equipmentId, kg: fabricationKg };
      setShown(null);
      return;
    }
    // A missing total (the result is being re-evaluated) keeps the last one as the reference for the next.
    if (fabricationKg === undefined) return;
    prev.current = { id: equipmentId, kg: fabricationKg };
    if (before.kg === undefined || before.kg === fabricationKg) return;
    if (!userHasActed()) return;
    const chip = deltaChip(before.kg, fabricationKg, unitSystem, rounding);
    if (!chip) {
      setShown(null);
      return;
    }
    seq.current += 1;
    setShown({ ...chip, seq: seq.current });
    // `unitSystem` and `rounding` only format the chip; a change of either is not an edit of the weight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipmentId, fabricationKg]);

  // The chip goes after `--dur-delta`; with reduced motion it stays until the next edit or equipment switch.
  useEffect(() => {
    if (!shown || prefersReducedMotion()) return;
    const timer = setTimeout(() => setShown(null), tokenMs('--dur-delta') || 2000);
    return () => clearTimeout(timer);
  }, [shown]);

  return shown;
}

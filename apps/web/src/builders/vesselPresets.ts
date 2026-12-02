// Vessel presets (PRD §11 "Stack / KO drum / filter housing", ADR-0081): the vessel quick-start form opened with
// other defaults. No new physics and no new equipment type — the result is a plain vessel-vertical or
// vessel-horizontal equipment built by `quickStartEquipment`. The numbers are product choices (nothing public
// states a "default stack"), listed in the Review issue so the maintainer can revisit them.
import type { QuickStartInput } from './quickstart';
import { defaultQuickStart } from './quickstart';

export type VesselPresetId = 'stack' | 'ko-drum' | 'filter-housing';

export interface VesselPreset {
  id: VesselPresetId;
  /** Form values that replace the plain vessel defaults; lengths mm. */
  defaults: Pick<
    QuickStartInput,
    | 'orientation'
    | 'insideDiameter'
    | 'shellThickness'
    | 'tlToTl'
    | 'headType'
    | 'headThickness'
    | 'support'
    | 'insulationThickness'
  >;
}

export const VESSEL_PRESETS: Readonly<Record<VesselPresetId, VesselPreset>> = {
  // A tall slender vertical vessel on a skirt.
  stack: {
    id: 'stack',
    defaults: {
      orientation: 'vertical',
      insideDiameter: 1500,
      shellThickness: 10,
      tlToTl: 30000,
      headType: 'head-ellip',
      headThickness: 10,
      support: 'skirt',
      insulationThickness: 0,
    },
  },
  // A flare / suction knock-out drum: horizontal on two saddles.
  'ko-drum': {
    id: 'ko-drum',
    defaults: {
      orientation: 'horizontal',
      insideDiameter: 2400,
      shellThickness: 14,
      tlToTl: 7200,
      headType: 'head-ellip',
      headThickness: 14,
      support: 'saddles',
      insulationThickness: 0,
    },
  },
  // A small vertical housing on legs, torispherical heads.
  'filter-housing': {
    id: 'filter-housing',
    defaults: {
      orientation: 'vertical',
      insideDiameter: 600,
      shellThickness: 8,
      tlToTl: 2000,
      headType: 'head-tori',
      headThickness: 8,
      support: 'legs',
      insulationThickness: 0,
    },
  },
};

/** The form values a preset opens with. */
export function vesselPresetInput(preset: VesselPreset, tag = ''): QuickStartInput {
  return { ...defaultQuickStart(preset.defaults.orientation, tag), ...preset.defaults };
}

// The vessel presets (PRD §11 "Stack / KO drum / filter housing"): the vessel form with other defaults. One file
// registers the three because they share the form and differ only in `VESSEL_PRESETS` (ADR-0081).
import { VesselQuickStart } from '../../builders/VesselQuickStart';
import { VESSEL_PRESETS, type VesselPresetId } from '../../builders/vesselPresets';
import { defineTemplate, type TemplateDef } from '../types';

const preset = (
  id: VesselPresetId,
  order: number,
  labelKey: TemplateDef['labelKey'],
  groupMatch: RegExp,
): TemplateDef =>
  defineTemplate({
    id,
    labelKey,
    order,
    produces: [
      VESSEL_PRESETS[id].defaults.orientation === 'vertical' ? 'vessel-vertical' : 'vessel-horizontal',
    ],
    groupMatch,
    Form: ({ kindSwitch }) => <VesselQuickStart kindSwitch={kindSwitch} preset={VESSEL_PRESETS[id]} />,
  });

const stack = preset('stack', 50, 'template.stack.label', /stack/i);
const koDrum = preset('ko-drum', 60, 'template.ko-drum.label', /knock|\bko\b/i);
const filterHousing = preset('filter-housing', 70, 'template.filter-housing.label', /filter/i);

export default [stack, koDrum, filterHousing];

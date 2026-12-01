// Material catalogue fixture for materials/ tests.
//
// These rows are TEST INPUTS, not shipped data: the real `materials` dataset is extracted in oet-datasets (M2
// item 5). Family names and default densities follow the PRD §14 table (carbon steel 7850, stainless 316
// type 8000, titanium 4510 kg/m³); nickel alloys have no single family density in PRD §14 ("8100–8900 per
// spec"), so the fixture family has none and its one spec carries an arbitrary 8890 to exercise the
// spec-over-family rule. Spec names are PRD §14's examples; ids are fixture ids.
import type { MaterialFamily, MaterialSpec, ProjectSettings } from '../../src/index';

export const FAMILIES: MaterialFamily[] = [
  { id: 'cs', name: 'Carbon steel', density: 7850, aliases: ['CS', 'C.S.'] },
  { id: 'ss316', name: 'Stainless 316 type', density: 8000, aliases: ['SS316', 'SS316L'] },
  { id: 'ni', name: 'Nickel alloys' },
  { id: 'ti', name: 'Titanium', density: 4510, aliases: ['Ti'] },
];

function spec(
  id: string,
  name: string,
  familyId: string,
  form: MaterialSpec['form'],
  extra: Partial<MaterialSpec> = {},
): MaterialSpec {
  return { id, name, familyId, form, aliases: [], scope: 'builtin', ...extra };
}

export const BUILTIN_SPECS: MaterialSpec[] = [
  spec('sa-516-70', 'SA-516 Gr.70', 'cs', 'plate'),
  spec('is-2062', 'IS 2062', 'cs', 'plate'),
  spec('is-2062-section', 'IS 2062 (section)', 'cs', 'section'),
  spec('sa-105', 'SA-105', 'cs', 'forging'),
  spec('sa-106-b', 'SA-106 Gr.B', 'cs', 'pipe'),
  spec('sa-179', 'SA-179', 'cs', 'tube'),
  spec('sa-234-wpb', 'SA-234 WPB', 'cs', 'fitting'),
  spec('sa-193-b7', 'SA-193 B7', 'cs', 'bolting'),
  spec('sa-240-316l', 'SA-240 316L', 'ss316', 'plate', { aliases: ['316L plate'] }),
  spec('sa-240-316', 'SA-240 316', 'ss316', 'plate'),
  spec('sa-182-f316l', 'SA-182 F316L', 'ss316', 'forging', { aliases: ['F316L'] }),
  spec('sa-312-tp316l', 'SA-312 TP316L', 'ss316', 'pipe'),
  spec('sb-575-c276', 'SB-575 C-276', 'ni', 'plate', { density: 8890, aliases: ['Hastelloy C-276'] }),
  spec('sb-265-gr2', 'SB-265 Gr.2', 'ti', 'plate'),
  spec('sb-338-gr2', 'SB-338 Gr.2', 'ti', 'tube'),
];

/** Project form-defaults. `casting` deliberately points at a spec the catalogue does not have. */
export const PROJECT_DEFAULTS: ProjectSettings['formDefaults'] = {
  plate: 'sa-516-70',
  forging: 'sa-105',
  pipe: 'sa-106-b',
  tube: 'sa-179',
  fitting: 'sa-234-wpb',
  bolting: 'sa-193-b7',
  section: 'is-2062-section',
  casting: 'sa-216-wcb',
};

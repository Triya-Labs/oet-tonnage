// Strings of the Hairpin / double-pipe template: its quick-start form and the runs it writes (ADR-0087).
export const strings = {
  'template.hairpin.label': 'Hairpin / double pipe',
  'template.hairpin.hint':
    'One hairpin built from pipe: an inner pipe (tube side) with a return bend inside an outer pipe (shell side, the annulus) closed at each end, plus annulus nozzles and a crossover. Everything lands on the Piping/coils tab and stays editable there.',
  'template.hairpin.legLength': 'Leg length',
  'template.hairpin.legLengthHint':
    'Outer pipe length of one leg; the inner pipe runs {mm150} past each end.',
  'template.hairpin.innerNps': 'Inner pipe NPS',
  'template.hairpin.innerSchedule': 'Inner schedule',
  'template.hairpin.outerNps': 'Outer pipe NPS',
  'template.hairpin.outerSchedule': 'Outer schedule',
  'template.hairpin.nozzleNps': 'Annulus nozzle NPS',
  'template.hairpin.flangeClass': 'Flange class',
  'template.hairpin.flangeClassHint': 'Weld-neck flanges on the inner pipe and the annulus nozzles.',
  'template.hairpin.closureThickness': 'Closure thickness',
  'template.hairpin.tubeDensity': 'Tube-side fluid',
  'template.hairpin.shellDensity': 'Shell-side fluid',
  'template.hairpin.error.density': 'Enter a density of 0 or more.',
  'template.hairpin.error.flangeClass': 'Enter a pressure class, e.g. 150.',
  'template.hairpin.error.schedule': 'Enter a schedule, e.g. 40 or STD.',
  'template.hairpin.error.outerNps': 'The outer pipe must be larger than the inner pipe.',
  'template.hairpin.run.inner': 'Inner pipe (tube side)',
  'template.hairpin.run.outer': 'Outer pipe (annulus)',
  'template.hairpin.run.nozzles': 'Annulus nozzles and crossover',
} as const;

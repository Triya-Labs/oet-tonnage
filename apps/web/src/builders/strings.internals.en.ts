// English strings of the Internals tab (ADR-0034). Merged into t() by app/i18n.ts; kept apart so
// tab work does not collide with edits of the shared string file.
export const internalsStrings = {
  'internals.label': 'Internals',
  'internals.notVessel': 'This equipment has no shell, so it has no internals.',
  'internals.empty': 'No internals yet. Add a row (Ctrl+Enter) for trays, packing or a demister.',
  'internals.kind.trays': 'Trays',
  'internals.kind.packing': 'Packing',
  'internals.kind.demister': 'Demister',
  'internals.kind.part': 'Library part',
  'internals.col.kind': 'Internal',
  'internals.col.trayType': 'Tray type',
  'internals.col.trayTypeDescription':
    'Sieve, valve, bubble-cap, dual-flow or chimney. The weight comes from the preset rate.',
  'internals.col.preset': 'Preset',
  'internals.col.presetDescription':
    'Dataset row that gives the kg/m² (trays, default GENERIC) or kg/m³ (packing, demister).',
  'internals.presetDefault': 'GENERIC (default)',
  'internals.col.element': 'On element',
  'internals.col.elementDescription': 'The shell the internal sits in; empty uses the first shell.',
  'internals.elementDefault': 'First shell',
  'internals.col.bottom': 'Bottom EL',
  'internals.col.bottomDescription':
    'Elevation of the lowest tray or of the bed bottom, from the bottom tangent line (left tangent line if horizontal).',
  'internals.col.top': 'Top EL',
  'internals.col.topDescription': 'Elevation of the highest tray.',
  'internals.col.spacing': 'Spacing',
  'internals.col.spacingDescription':
    'Tray spacing. Count = floor((top − bottom) / spacing) + 1 unless entered.',
  'internals.col.count': 'Count',
  'internals.col.countDescription': 'Number of trays; empty derives it from the range and spacing.',
  'internals.countAuto': 'auto',
  'internals.col.bedHeight': 'Bed height',
  'internals.col.bedHeightDescription': 'Packed height; weight = cross-section × height × kg/m³.',
  'internals.col.elevation': 'EL',
  'internals.col.elevationDescription': 'Elevation of the demister, for the sketch and the element position.',
  'internals.col.area': 'Area',
  'internals.col.areaDescription': 'Pad area; empty uses the cross-section of the element.',
  'internals.col.kgPerM3': 'Bed density',
  'internals.col.kgPerM3Description': 'Overrides the preset bulk density of the packing.',
  'internals.col.kgPerM2': 'Pad rate',
  'internals.col.kgPerM2Description': 'Overrides the preset (density × 150 mm pad) with a kg/m² rate.',
  'internals.col.grid': 'Support grid',
  'internals.col.gridDescription':
    'Packing support grid, kg/m² of cross-section. No rate means no grid weight.',
  'internals.col.holdDown': 'Hold-down',
  'internals.col.holdDownDescription':
    'Packing hold-down grid, kg/m² of cross-section. No rate means no weight.',
  'internals.col.ring': 'Support ring',
  'internals.col.ringDescription': 'Tray support rings (w 60 × t 10 by default). Clear to leave them out.',
  'internals.col.welded': 'Welded',
  'internals.col.weldedDescription': 'Demister welded in place instead of loose.',
  'internals.col.shopFitted': 'Shop fitted',
  'internals.col.shopFittedDescription':
    'Installed in the shop. Clear for trays or internals fitted on site: they leave fabrication and the shop hydrotest.',
  'internals.col.installedDuringTest': 'In test',
  'internals.col.installedDuringTestDescription':
    'Installed during the hydrotest, so it displaces test water (and counts in the test weight).',
  'internals.col.weight': 'Weight',
  'internals.col.weightDescription':
    'Finished weight of this internal (all its lines) from the kernel; hover for the basis.',
  'internals.col.material': 'Material',
  'internals.col.materialDescription':
    'Plate spec of the tray decks, for the MTO; empty uses the plate form-default.',
  'internals.materialDefault': 'Form default',
  'internals.error.notUsed': 'A {kind} has no {field}; clear it.',
  'internals.error.preset': 'Not a {kind} preset.',
} as const;

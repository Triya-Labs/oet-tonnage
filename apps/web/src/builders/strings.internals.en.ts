// English strings of the Internals tab (ADR-0034). Merged into t() by app/i18n.ts; kept apart so
// tab work does not collide with edits of the shared string file.
export const internalsStrings = {
  'internals.label': 'Internals',
  'internals.notVessel':
    'There is no list of internals for this type of equipment. Add them on the Attachments/custom tab: press Build your own part and count it as welded inside.',
  'internals.empty':
    'No internals yet. Add a row (Ctrl+Enter) for trays, packing, a demister or a part such as an internal dome.',
  'internals.kind.trays': 'Trays',
  'internals.kind.packing': 'Packing',
  'internals.kind.demister': 'Demister',
  'internals.kind.part': 'Listed item',
  'internals.col.kind': 'Internal',
  'internals.col.trayType': 'Tray type',
  'internals.col.trayTypeDescription':
    'Sieve, valve, bubble-cap, dual-flow or chimney. The weight comes from the usual weight per area.',
  'internals.col.preset': 'Usual weight of',
  'internals.col.presetDescription':
    'What the {areal} (trays) or {density} (packing, demister) is taken from.',
  'internals.presetDefault': 'General tray',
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
  'internals.col.countDescription':
    'Number of trays (empty derives it from the range and spacing), or how many of the part.',
  'internals.countAuto': 'auto',
  'internals.col.bedHeight': 'Bed height',
  'internals.col.bedHeightDescription': 'Packed height; weight = cross-section × height × {density}.',
  'internals.col.elevation': 'EL',
  'internals.col.elevationDescription':
    'Elevation of the demister or item, for the sketch and its place on the vessel.',
  'internals.col.part': 'Which item',
  'internals.col.partDescription':
    'Vortex breaker, baffle, support ring … (rows of the kind Listed item). Its sizes follow the vessel; see and change them under the table.',
  'internals.col.area': 'Area',
  'internals.col.areaDescription': 'Pad area; empty uses the cross-section of the element.',
  'internals.col.kgPerM3': 'Bed density',
  'internals.col.kgPerM3Description':
    'Type the bulk density of the packing yourself. Empty uses the usual one.',
  'internals.col.kgPerM2': 'Pad rate',
  'internals.col.kgPerM2Description':
    'Type the {areal} of the pad yourself. Empty uses the usual density and a {mm150} pad.',
  'internals.col.grid': 'Support grid',
  'internals.col.gridDescription':
    'Packing support grid, {areal} of cross-section. No rate means no grid weight.',
  'internals.col.holdDown': 'Hold-down',
  'internals.col.holdDownDescription':
    'Packing hold-down grid, {areal} of cross-section. No rate means no weight.',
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
    'Finished weight of this internal. Hover the value to see how it is worked out.',
  'internals.col.material': 'Material',
  'internals.col.materialDescription':
    'Plate material of the tray decks. Empty uses the usual plate material.',
  'internals.materialDefault': 'Usual material',
  'internals.error.notUsed': 'A {kind} has no {field}; clear it.',
  'internals.error.preset': 'Not in the list of usual weights for {kind}.',
  'internals.error.partMissing': 'This item is not available. Pick another one.',

  'platforms.label': 'Platforms',
  'platforms.notVessel': 'This equipment has no shell, so it has no platforms.',
  'platforms.empty': 'No platforms yet. Add a row (Ctrl+Enter), or paste elevations from Excel.',
  'platforms.col.elevation': 'Elevation',
  'platforms.col.elevationDescription':
    'Elevation of the platform from the bottom tangent line. It places the platform in the sketch; it does not change the weight.',
  'platforms.col.span': 'Span',
  'platforms.col.spanDescription': 'Angle the platform covers around the shell, degrees (360 = full ring).',
  'platforms.col.width': 'Width',
  'platforms.col.widthDescription': 'Radial width of the grating from the platform inner edge.',
  'platforms.col.preset': 'Grating',
  'platforms.col.presetDescription': 'Type of grating; it gives the weight in {areal}.',
  'platforms.col.clearance': 'Clearance',
  'platforms.col.clearanceDescription':
    'Gap between the shell (or its insulation) and the platform; empty means {mm50}.',
  'platforms.col.handrail': 'Handrail',
  'platforms.col.handrailDescription':
    'Handrail weight ({linear}) along the outer edge. Empty uses 1-1/2" pipe railing, 0 means no handrail.',
  'platforms.handrailDefault': 'usual',
  'platforms.col.ladderHeight': 'Ladder height',
  'platforms.col.ladderHeightDescription': 'Height of a ladder reaching the platform; empty means no ladder.',
  'platforms.col.ladderRate': 'Ladder weight',
  'platforms.col.ladderRateDescription':
    'Ladder weight per metre of height. No built-in ladder rate is vendored yet, so enter it.',
  'platforms.col.cageRate': 'Cage weight',
  'platforms.col.cageRateDescription': 'Ladder cage weight per metre of height; empty means no cage.',
  'platforms.col.clips': 'Clips',
  'platforms.col.clipsDescription': 'Support clips of the platform. Not changed here.',
  'platforms.noClips': 'none',
  'platforms.col.weight': 'Weight',
  'platforms.col.weightDescription':
    'Finished weight of the platform: grating, handrail, ladder and clips. Hover the value to see how it is worked out.',
  'platforms.error.noLadder': 'Enter a ladder height first.',
  'platforms.error.ladderRate': 'Enter the ladder weight per length; 0 weighs nothing.',
  'platforms.error.span': 'Span must be more than 0 and at most 360°.',
} as const;

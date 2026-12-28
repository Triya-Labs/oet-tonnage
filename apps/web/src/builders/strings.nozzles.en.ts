// English strings of the Nozzles, Supports and Settings tabs (M3.4, ADR-0033). Merged in app/i18n.ts.
export const nozzleTabStrings = {
  // Nozzles
  'nozzles.label': 'Nozzles',
  'nozzles.empty': 'No nozzles yet. Paste the nozzle list from Excel, or add a row (Ctrl+Enter).',
  'nozzles.flange.WN': 'Weld neck',
  'nozzles.flange.WN-B': 'Weld neck B16.47 Series B',
  'nozzles.flange.SO': 'Slip-on',
  'nozzles.flange.LWN': 'Long weld neck',
  'nozzles.flange.LJ': 'Lap joint',
  'nozzles.flange.none': 'No flange',
  'nozzles.pad.rule': 'By rule',
  'nozzles.pad.none': 'None',
  'nozzles.col.mark': 'Mark',
  'nozzles.col.markDescription':
    'Nozzle mark from the datasheet (N1, M1, …). Marks are unique in the equipment.',
  'nozzles.col.service': 'Service',
  'nozzles.col.serviceDescription': 'What the nozzle is for, as on the datasheet: Feed inlet, Drain, Manway.',
  'nozzles.col.qty': 'Qty',
  'nozzles.col.qtyDescription': 'Number of identical nozzles of this mark.',
  'nozzles.col.nps': 'NPS',
  'nozzles.col.npsDescription': 'Nominal pipe size in inches, as on the datasheet: 6, 0.75, 1-1/2.',
  'nozzles.col.cls': 'Class',
  'nozzles.col.clsDescription': 'Pressure class: 150, 300, 600, 900, 1500, 2500.',
  'nozzles.col.flangeType': 'Flange',
  'nozzles.col.flangeTypeDescription':
    'WN weld neck (above 24 inch: B16.47 Series A), WN-B weld neck B16.47 Series B (26 to 60 inch), SO slip-on, LWN long weld neck (the catalogue weight includes the neck), LJ lap joint, none for a plain nozzle.',
  'nozzles.col.facing': 'Facing',
  'nozzles.col.facingDescription':
    'Flange facing: RF raised face, RTJ ring joint, FF flat face. It is printed in the nozzle list. The weights are those of the flange table and do not change with it.',
  'nozzles.facing.RF': 'Raised face',
  'nozzles.facing.RTJ': 'Ring joint',
  'nozzles.facing.FF': 'Flat face',
  'nozzles.col.schedule': 'Sch.',
  'nozzles.col.scheduleDescription': 'Pipe schedule of the neck: 40, 80S, STD, XS.',
  'nozzles.col.projection': 'Projection',
  'nozzles.col.projectionDescription':
    'Length outside the shell or head, up to the flange face. Empty uses the usual projection for this size, from the data book.',
  'nozzles.col.insideProjection': 'Inside proj.',
  'nozzles.col.insideProjectionDescription': 'Neck length inside the vessel (set-in or internal extension).',
  'nozzles.col.blind': 'Blind',
  'nozzles.col.blindDescription':
    'A blind flange and its bolting are supplied with the vessel (manways, spare nozzles).',
  'nozzles.col.pad': 'Pad',
  'nozzles.col.padDescription':
    'Reinforcing pad: "By rule" uses the pad rule of the project (type an OD or thickness to change it), "None" has no pad.',
  'nozzles.col.padOd': 'Pad OD',
  'nozzles.col.padOdDescription': 'Pad outside diameter. Empty uses the pad rule.',
  'nozzles.col.padThickness': 'Pad t',
  'nozzles.col.padThicknessDescription':
    'Pad thickness. Empty uses the pad rule (shell thickness or a fixed value).',
  'nozzles.col.davit': 'Davit',
  'nozzles.col.davitDescription': 'A davit for the blind flange (manways); its weight follows the size.',
  'nozzles.col.element': 'On element',
  'nozzles.col.elementDescription': 'The element the nozzle sits on. Empty means the first shell.',
  'nozzles.col.elevation': 'Elevation',
  'nozzles.col.elevationDescription':
    'Position along the vessel axis from the first tangent line, for the sketch. Empty places it mid-element.',
  'nozzles.col.elevationTank':
    'Centreline height above the top of the bottom plate. It picks the plate: above the shell the roof, below 0 the bottom, otherwise the shell course holding it (a seam goes to the upper course). Empty counts as the bottom course.',
  'nozzles.col.host': 'On',
  'nozzles.col.hostTank':
    'The plate the nozzle goes through, from its elevation. It sets the neck, pad and cut-out thickness.',
  'nozzles.host.shell': 'Course {n}, t {t}',
  'nozzles.host.roof': 'Roof, t {t}',
  'nozzles.host.bottom': 'Bottom, t {t}',
  'nozzles.host.guess': '(no elevation)',
  'nozzles.col.orientation': 'Orient. °',
  'nozzles.col.orientationDescription':
    'Angle in degrees for the sketch: 0 is up (north), 90 to the right, clockwise. Empty alternates sides.',
  'nozzles.col.weight': 'Weight',
  'nozzles.col.weightDescription':
    'Finished weight of the nozzle: neck, flange, pad, blind, davit and bolting, minus the plate cut out. Hover the value to see how it is worked out.',
  'nozzles.col.neckMaterial': 'Neck material',
  'nozzles.col.flangeMaterial': 'Flange material',
  'nozzles.col.boltingMaterial': 'Bolting material',
  'nozzles.col.padMaterial': 'Pad material',
  'nozzles.col.materialDescription':
    '{form} material for this part of the nozzle. Empty uses the usual material.',
  'nozzles.materialDefault': 'Usual material',
  'nozzles.elementUnknown': 'Unknown element',
  'nozzles.elementFirstShell': 'First shell',
  'nozzles.error.negative': 'Must not be negative.',
  'nozzles.error.lwnProjection':
    'A long weld neck has its neck in the catalogue weight; clear the inside projection.',
  'nozzles.error.padOff': 'This nozzle has no pad; set the pad to By rule or clear the cell.',
  'nozzles.error.duplicateMark': 'Another nozzle has this mark.',
  'nozzles.error.nps': '"{text}" is not a pipe size. Use 6, 3/4, 1-1/2, 150 NB or DN 150.',
  'nozzles.error.sizeMissing': 'Enter the pipe size.',
  'nozzles.error.cls': '"{text}" is not a pressure class. Use 150, 300# or Class 600.',
  'nozzles.error.flange':
    '"{text}" is not a flange type in the tables. Use WN, SO, LWN, LJ or No flange; WNRF and the like are read too.',
  'nozzles.error.facing': '"{text}" is not a facing. Use RF, RTJ or FF.',
  'nozzles.error.place': '"{text}" is not a part of this vessel. Pick it in the On element column.',
  'nozzles.paste.title': 'Paste your nozzle list',
  'nozzles.paste.reads':
    'Read: nozzle number, service, quantity, size in inches or NB, rating, flange type and facing (WNRF, LWN, RTJ), schedule, projection from the shell or from the centreline, inside projection, blind, pad, davit, the head or shell it sits on, elevation, angle. Units in the headings are followed.',
  'nozzles.paste.projectionFrom': 'The projection is measured from',
  'nozzles.paste.fromShell': 'the outside of the shell or head',
  'nozzles.paste.fromCentreline': 'the centreline of the vessel (nozzles on a head: from the tangent line)',
  'nozzles.paste.inside.centreline':
    '{at} from the centreline does not reach outside the shell ({edge}), so the usual projection is used. For a nozzle on a head, pick the head in On element and enter the projection.',
  'nozzles.paste.inside.tangent':
    '{at} from the tangent line does not reach outside the head ({edge}), so the usual projection is used.',
  'nozzles.paste.noDiameter':
    '{at} from the centreline cannot be used here because the place or diameter is not known. The usual projection is used.',
  'nozzles.error.degrees': '"{text}" is not an angle in degrees.',
  'nozzles.error.degreesRange': 'Use 0 to 360 degrees.',

  // Supports
  'supports.label': 'Supports',
  'supports.empty':
    'No supports yet. Add a row (Ctrl+Enter) and pick one: skirt base, saddles, legs, brackets or a ring girder.',
  'supports.col.part': 'Support',
  'supports.col.partDescription':
    'Type of support. Its sizes follow the vessel and the load on it; see and change them below the table.',
  'supports.col.qty': 'Sets',
  'supports.col.qtyDescription': 'Number of complete sets (a saddle set already has its two saddles).',
  'supports.col.element': 'On element',
  'supports.col.elementDescription':
    'The shell the support sits on; its diameter and thickness set the sizes. Empty uses the first shell.',
  'supports.col.elevation': 'Elevation',
  'supports.col.elevationDescription':
    'Position along the vessel axis from the first tangent line, for the sketch. Empty places the support by its type.',
  'supports.col.materialDescription':
    'Material of the whole support. Pipe and sections in it use the same family. Empty uses the equipment material.',
  'supports.col.weight': 'Weight',
  'supports.col.weightDescription': 'Finished weight of the support; hover to see how it is made up.',
  'supports.outdated':
    'This project was saved with older support sizes. These are now weighed with the current sizes, so check them: {list}.',
  'supports.outdatedKeep': 'Use the current sizes',
  'supports.elementBody': 'First shell',
  'supports.elementUnknown': 'Unknown element',
  'supports.error.partMissing': 'This support is not available. Pick another one.',

  // Settings
  'settings.label.forms': 'Usual materials',
  'settings.label.allowance': 'Allowances',
  'settings.label.rules': 'What counts in which weight',
  'settings.label.nozzles': 'Nozzle rules',
  'settings.intro':
    'Change a value here and it holds for this equipment only. Empty cells use the values of the project; press Ctrl+Delete on a row to go back to them.',
  'settings.hint.forms':
    'The material used where an element or part has none of its own. Changing the plate also changes flanges, pipe and bolting to match.',
  'settings.hint.allowance':
    'Allowance in percent of the modelled weight, by group and design stage. Empty cells use the project’s allowances.',
  'settings.projectAllowance': 'Change the project’s allowances in the data book',
  'settings.label.project': 'For the whole project',
  'settings.hint.project': 'These are in the data book and hold for every equipment of the project.',
  'settings.project.projection': 'Nozzle projection',
  'settings.project.allowance': 'Allowances',
  'settings.project.cost': 'Cost rates',
  'settings.project.stress': 'Allowable stress',
  'settings.hint.rules':
    'Which of the five weights each group counts in. Tick "Own row", or change a tick, to set it for this equipment.',
  'settings.hint.nozzles':
    'Whether a nozzle removes the shell plate it cuts out, and how the reinforcing pad is sized.',
  'settings.inherit': 'As in the project',
  'settings.inheritShort': '—',
  'settings.col.form': 'Made from',
  'settings.col.projectDefault': 'Project',
  'settings.col.projectDefaultDescription': 'The usual material of the project.',
  'settings.col.override': 'This equipment',
  'settings.col.formOverrideDescription':
    'The usual material for this equipment. Empty uses that of the project.',
  'settings.basis.projectForm': 'Usual material of the project for {form}',
  'settings.col.category': 'Group',
  'settings.col.allowanceDescription':
    'Allowance at the stage {maturity}. Empty uses the project’s allowance.',
  'settings.col.projectValues': 'Project values',
  'settings.col.projectValuesDescription':
    'The project’s allowances of the group, in the order of the columns.',
  'settings.col.overridden': 'Own row',
  'settings.col.overriddenDescription':
    'This equipment has its own ticks for the group; untick to use those of the project.',
  'settings.col.flagDescription': 'Whether the group counts in the {bucket} weight.',
  'settings.col.cutout': 'Shell cut-out',
  'settings.col.cutoutDescription': 'Deduct the shell plate removed for each nozzle opening.',
  'settings.col.padOverridden': 'Own pad rule',
  'settings.col.padOverriddenDescription':
    'This equipment sizes pads by its own rule instead of the project rule.',
  'settings.col.padOdFactor': 'Pad OD ×',
  'settings.col.padOdFactorDescription': 'Pad outside diameter as a multiple of the neck outside diameter.',
  'settings.col.padMode': 'Pad thickness',
  'settings.col.padModeDescription': 'Pad thickness equals the shell thickness, or a fixed value.',
  'settings.col.padFixed': 'Fixed pad t',
  'settings.col.padFixedDescription': 'Pad thickness when the pad thickness is fixed.',
  'settings.padMode.shell': 'Shell thickness',
  'settings.padMode.fixed': 'Fixed',
  'settings.cutout.project': 'Project ({state})',
  'settings.cutout.deduct': 'Deduct',
  'settings.cutout.keep': 'Do not deduct',
  'settings.error.specUnknown': 'This material is not in the materials table.',
  'settings.error.specForm': '{name} is for {form}; pick a material for {want}.',
  'settings.error.percent': '"{text}" is not a percentage.',
  'settings.error.percentRange': 'Use 0 to 100 %.',
  'settings.error.number': '"{text}" is not a number.',
  'settings.error.padFixedNeeded': 'A fixed pad thickness needs a value.',
  'settings.error.padFixedUnused': 'The pad thickness follows the shell; clear this or choose Fixed.',
  'settings.form.plate': 'Plate',
  'settings.form.forging': 'Forging',
  'settings.form.pipe': 'Pipe',
  'settings.form.tube': 'Tube',
  'settings.form.fitting': 'Fitting',
  'settings.form.bolting': 'Bolting',
  'settings.form.section': 'Section',
  'settings.form.casting': 'Casting',
  'settings.category.pressure': 'Pressure parts',
  'settings.category.nozzle': 'Nozzles',
  'settings.category.bolting': 'Bolting',
  'settings.category.support': 'Supports',
  'settings.category.welded-internal': 'Welded internals',
  'settings.category.welded-external': 'Welded externals',
  'settings.category.coil': 'Coils',
  'settings.category.piping': 'Piping',
  'settings.category.lining': 'Lining',
  'settings.category.tray': 'Trays',
  'settings.category.packing': 'Packing',
  'settings.category.platform': 'Platforms',
  'settings.category.insulation': 'Insulation',
  'settings.category.fireproofing': 'Fireproofing',
  'settings.category.loose': 'Loose items',
  'settings.category.liquid': 'Operating liquid',
  'settings.category.test-water': 'Test water',
  'settings.category.anchor-bolt': 'Anchor bolts',
  'settings.category.tray-site': 'Trays, site-fitted',

  // EditableTable with a fixed set of rows
  'table.resetRow': 'Reset',
  'table.resetRowTitle': 'Go back to the project values (Ctrl+Delete)',
  'table.rowReset': 'The row uses the project values again.',

  // Sketch
  'sketch.nozzle': 'Nozzle {mark} {size}"',
  'sketch.support': '{name}',
} as const;

// Strings of the jacketed reactor template: its quick-start form and the Jackets panel on the Elements tab (ADR-0086).
export const strings = {
  'template.reactor.label': 'Jacketed reactor',
  'template.reactor.hint':
    'A vertical vessel with a jacket round the bottom head, an agitator nozzle on the top head and the agitator and its drive as loose weights in operating. Everything stays editable in the tabs.',
  'template.reactor.service': 'Jacketed reactor',
  'template.reactor.jacket': 'Jacket',
  'template.reactor.jacketTitle':
    'Conventional: a jacket shell and head round the vessel. Dimple: covered area × sheet thickness (14 gauge from the dimple dataset unless you enter a mass per area). Limpet: weighed by mass per area. A geometric half-pipe coil goes on the Piping/coils tab instead.',
  'template.reactor.jacketHeight': 'Jacket top',
  'template.reactor.jacketHeightTitle':
    'Top of the jacket above the bottom tangent line; the jacket covers the bottom head and the shell up to here.',
  'template.reactor.jacketGap': 'Annular gap',
  'template.reactor.jacketGapTitle': 'Clear gap between the vessel OD and the jacket ID.',
  'template.reactor.jacketDepth': 'Channel depth',
  'template.reactor.jacketDepthTitle':
    'Mean depth of the jacket channels, for the jacket fluid and test water (covered area × depth). Blank: no fluid or test water.',
  'template.reactor.jacketThickness': 'Jacket thickness',
  'template.reactor.jacketKgPerM2': 'Jacket mass',
  'template.reactor.jacketKgPerM2Title':
    'Mass per covered area from the jacket supplier. Limpet: required. Dimple: blank weighs the 14 gauge jacket sheet (dimple dataset) × covered area.',
  'template.reactor.agitatorNps': 'Agitator nozzle',
  'template.reactor.agitatorNpsTitle':
    'Nozzle A1 on the top head for the agitator mount: Sch 40 neck, class 150 WN flange, no blind (the agitator flange closes it).',
  'template.reactor.agitatorKg': 'Agitator',
  'template.reactor.driveKg': 'Drive',
  'template.reactor.looseTitle':
    'Loose weight in the operating bucket, from the agitator vendor. Blank adds a zero-weight row to fill in later.',
  'template.reactor.fromVendor': 'from vendor',
  'template.reactor.agitatorDescription': 'Agitator (shaft and impellers)',
  'template.reactor.driveDescription': 'Agitator drive (motor and gearbox)',
  'template.reactor.error.jacketHeight': 'Must be at most the TL–TL length ({max}).',
  'template.reactor.error.flatHead': 'A jacket covers the bottom head, which must be dished.',

  'template.reactor.jacket.title': 'Jackets',
  'template.reactor.jacket.sketch': 'Jacket',
  'template.reactor.jacket.empty':
    'No jacket. Add a conventional, dimple or limpet jacket (Ctrl+Enter); a half-pipe coil by geometry goes on the Piping/coils tab.',
  'template.reactor.jacket.hint':
    'The jacket fluid counts in operating, the jacket test water in each hydrotest the vessel is tested in. Heights are from the bottom tangent line.',
  'template.reactor.jacket.kind.conventional': 'Conventional',
  'template.reactor.jacket.kind.dimple': 'Dimple',
  'template.reactor.jacket.kind.limpet': 'Limpet (by area)',
  'template.reactor.jacket.kind.none': 'None',
  'template.reactor.jacket.test.full': 'Full',
  'template.reactor.jacket.test.none': 'Empty',
  'template.reactor.jacket.error.notUsed': 'Not used by this jacket kind.',
  'template.reactor.jacket.col.kind': 'Kind',
  'template.reactor.jacket.col.kindHelp':
    'Conventional: jacket shell, closure rings or a jacket head, by geometry. Dimple: covered area × mass per area, else × sheet thickness. Limpet: covered area × mass per area.',
  'template.reactor.jacket.col.label': 'Label',
  'template.reactor.jacket.col.labelHelp': 'Name in the BOM, e.g. "Lower zone".',
  'template.reactor.jacket.col.bottomHead': 'Bottom head',
  'template.reactor.jacket.col.bottomHeadHelp':
    'The jacket also covers the bottom head (a jacket head of the same type, gap at the apex = the annular gap).',
  'template.reactor.jacket.col.bottom': 'From',
  'template.reactor.jacket.col.bottomHelp':
    'Bottom of the jacketed band above the bottom tangent line; a closure ring closes it. Not used with the bottom head.',
  'template.reactor.jacket.col.top': 'To',
  'template.reactor.jacket.col.topHelp':
    'Top of the jacketed band above the bottom tangent line; a closure ring closes it. Must stay on the shell.',
  'template.reactor.jacket.col.gap': 'Gap',
  'template.reactor.jacket.col.gapHelp':
    'Conventional: annular gap, vessel OD to jacket ID. Dimple/limpet: mean channel depth for the fluid volume.',
  'template.reactor.jacket.col.thickness': 'Wall',
  'template.reactor.jacket.col.thicknessHelp':
    'Conventional: jacket shell and head thickness. Dimple: jacket sheet thickness; blank = 14 gauge from the dimple dataset.',
  'template.reactor.jacket.col.closure': 'Closure',
  'template.reactor.jacket.col.closureHelp': 'Closure ring thickness; blank = the jacket wall.',
  'template.reactor.jacket.col.kgPerM2': 'Mass/area',
  'template.reactor.jacket.col.kgPerM2Help':
    'Dimple/limpet: mass per covered area from the supplier. Wins over a dimple sheet thickness; required for limpet.',
  'template.reactor.jacket.col.fluid': 'Fluid ρ',
  'template.reactor.jacket.col.fluidHelp': 'Jacket fluid density in operating; blank = no fluid.',
  'template.reactor.jacket.col.test': 'Test',
  'template.reactor.jacket.col.testHelp':
    'Full: the jacket holds test water in each hydrotest the vessel is tested in. Empty: tested on its own.',
  'template.reactor.jacket.col.weight': 'Steel',
  'template.reactor.jacket.col.weightHelp':
    'The kernel’s jacket weight: shell, head and closure rings, or area × rate.',
  'template.reactor.jacket.col.fluidWeight': 'Fluid',
  'template.reactor.jacket.col.fluidWeightHelp': 'Jacket fluid, operating only.',
  'template.reactor.jacket.col.testWeight': 'Test water',
  'template.reactor.jacket.col.testWeightHelp': 'Jacket test water in each hydrotest bucket.',
} as const;

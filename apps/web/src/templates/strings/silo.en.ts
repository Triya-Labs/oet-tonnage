// Strings of the silo / hopper template: its quick-start form and the stored-material wording of the liquids panel
// (ADR-0084).
export const strings = {
  'template.silo.label': 'Silo / hopper',
  'template.silo.hint':
    'Hopper or flat bottom, cylinder, roof and supports; the stored material fills from the outlet. Defaults are starting points to edit.',
  'template.silo.insideDiameter': 'Inside diameter',
  'template.silo.cylinderHeight': 'Cylinder height',
  'template.silo.cylinderHeightTitle':
    'Straight shell from the hopper junction (or bottom plate) to the roof.',
  'template.silo.shellThickness': 'Shell t',
  'template.silo.bottom': 'Bottom',
  'template.silo.bottom.cone': 'Hopper cone',
  'template.silo.bottom.flat': 'Flat',
  'template.silo.hopperAngle': 'Hopper angle',
  'template.silo.hopperAngleTitle': 'Hopper wall angle from horizontal.',
  'template.silo.outletDiameter': 'Outlet ID',
  'template.silo.bottomThickness': 'Bottom t',
  'template.silo.roof': 'Roof',
  'template.silo.roof.flat': 'Flat plate',
  'template.silo.roof.cone': 'Cone, 15°',
  'template.silo.roofThickness': 'Roof t',
  'template.silo.support': 'Support',
  'template.silo.support.legs': 'Legs',
  'template.silo.support.skirt': 'Skirt',
  'template.silo.support.none': 'None',
  'template.silo.clearance': 'Clearance',
  'template.silo.clearanceTitle':
    'Clear height from grade to the outlet (or the bottom plate); sets the leg or skirt length.',
  'template.silo.materialName': 'Stored material',
  'template.silo.materialNamePlaceholder': 'e.g. Cement',
  'template.silo.bulkDensity': 'Bulk density',
  'template.silo.fill': 'Fill',
  'template.silo.fillTitle': 'Fill level as a percentage of the hopper and cylinder height, from the outlet.',
  'template.silo.summary': 'Hopper height {hopper} {unit}; fill level {level} {unit} from the outlet.',

  'template.silo.error.fill': 'Must be between 0 and 100 %.',
  'template.silo.error.angle': 'Must be more than 0° and less than 90°.',
  'template.silo.error.outlet': 'Must be less than the inside diameter ({max} mm).',
  'template.silo.error.coneRoof': 'A cone roof needs an inside diameter above its {min} mm crown opening.',

  'template.silo.liquids.title': 'Stored material and hydrotest',
  'template.silo.liquids.operating': 'Stored material',
  'template.silo.liquids.operatingLabel': 'Stored material',
  'template.silo.liquids.operatingEmpty':
    'Nothing stored. Add a row for the stored material: fill level from the outlet and its bulk density.',
  'template.silo.liquids.density': 'Bulk density',
  'template.silo.liquids.densityDescription': 'Bulk density of the stored material (loose, as filled).',
  'template.silo.liquids.mass': 'Stored',
} as const;

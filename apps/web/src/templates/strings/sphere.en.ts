// Strings of the Storage sphere template: its quick-start form and the sphere columns panel on the Supports tab
// (ADR-0083).
export const strings = {
  'template.sphere.label': 'Storage sphere',
  'template.sphere.hint':
    'A sphere shell on columns at the equator with X-bracing in every bay. Column count and equator height follow the shell size (a stated rule under review); every value can be changed later on the Elements and Supports tabs.',
  'template.sphere.insideDiameter': 'Inside diameter',
  'template.sphere.thickness': 'Shell thickness',
  'template.sphere.columnCount': 'Columns',
  'template.sphere.columnCountHint':
    'Smallest even count, at least 4, with columns no more than 5 m apart along the equator.',
  'template.sphere.columnSection': 'Column section',
  'template.sphere.equatorHeight': 'Equator height',
  'template.sphere.equatorHeightHint': 'Sphere centre above the column bases: radius + 2.5 m clear.',
  'template.sphere.bracingSection': 'Bracing section',
  'template.sphere.bracingPlaceholder': 'blank = no bracing',
  'template.sphere.error.columnCount': 'Enter a whole number of columns from 3 to 64.',
  'template.sphere.error.section': 'Enter a section designation, e.g. ISHB 450.',

  'template.sphere.panel.title': 'Sphere columns and bracing',
  'template.sphere.panel.intro':
    'Columns stand on the sphere’s outside radius from the base plates to the equator; one X of two diagonals braces each bay below the shell. A blank length is taken from the geometry.',
  'template.sphere.panel.equatorHeight': 'Equator height',
  'template.sphere.panel.columnCount': 'Columns',
  'template.sphere.panel.columnSection': 'Column section',
  'template.sphere.panel.columnLength': 'Column length',
  'template.sphere.panel.bracingSection': 'Bracing section',
  'template.sphere.panel.bracingBays': 'Braced bays',
  'template.sphere.panel.bracingHeight': 'Bracing height',
  'template.sphere.panel.bracingLength': 'Diagonal length',
  'template.sphere.panel.fromGeometry': 'from geometry',
  'template.sphere.panel.allBays': 'every bay',
  'template.sphere.panel.columnsWeight': 'Columns',
  'template.sphere.panel.bracingWeight': 'Bracing',
  'template.sphere.panel.defaults': 'Use defaults for this sphere',
  'template.sphere.panel.add': 'Add sphere columns',
  'template.sphere.panel.none':
    'This sphere has no columns yet. Add them to weigh columns and bracing from the section datasets.',
  'template.sphere.panel.count': 'Whole number, 0 or more.',
} as const;

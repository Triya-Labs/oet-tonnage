// Strings of the equipment list (M9 step 6). Words an engineer uses; no software terms.
export const listStrings = {
  'list.title': 'Equipment list',
  'list.open': 'Equipment list',
  'list.total.one': '{mass} for 1 item',
  'list.total.other': '{mass} for {n} items',
  'list.totalNote': 'Fabricated weight, allowance included',
  'list.totalShort.one': '1 item has no weight yet, so the total is short',
  'list.totalShort.other': '{n} items have no weight yet, so the total is short',
  'list.add': 'Add equipment',
  'list.paste': 'Paste from Excel',
  'list.table': 'Equipment list',
  'list.view': 'Columns',
  'list.view.sizes': 'Sizes and thickness',
  'list.view.weights': 'Weights and comparison',
  'list.pressureIn': 'Pressure in',
  'list.pressure.bar': 'bar g',
  'list.pressure.kgcm2': 'kg/cm² g',
  'list.pressure.mpa': 'MPa g',
  'list.pressure.psi': 'psi g',
  'list.empty': 'No equipment yet. Paste your list from Excel, or add the items one by one.',
  'list.legend':
    '* Preliminary thickness, worked out from pressure and temperature. Click it to see how. A thickness in colour was typed by you.',

  'list.preliminary': 'preliminary',

  // Columns
  'list.col.tag': 'Tag',
  'list.col.service': 'Service',
  'list.col.kind': 'Type',
  'list.col.material': 'Material',
  'list.col.diameter': 'ID',
  'list.col.length': 'Length TL‑TL',
  'list.col.lengthHelp':
    'Vessels: tangent line to tangent line. Exchangers: tube length. Tanks: height of the shell.',
  'list.col.size': 'Size (ID × length)',
  'list.col.pressure': 'Design press.',
  'list.col.pressureHelp':
    'Gauge pressure. Type 3.5 / FV for full vacuum too, ATM for atmospheric, and shell / tube for an exchanger.',
  'list.col.tubePressure': 'Tube side design press.',
  'list.col.temperature': 'Design temp.',
  'list.col.temperatureHelp':
    'The highest design temperature. For an exchanger type shell / tube when they differ.',
  'list.col.tubeTemperature': 'Tube side design temp.',
  'list.col.corrosion': 'Corr. allow.',
  'list.col.corrosionHelp':
    '{ca} for carbon and low-alloy steel and 0 for the rest, until you type another value.',
  'list.col.thickness': 'Shell thk',
  'list.col.thicknessHelp':
    'Leave it empty to have it worked out from the design pressure and temperature. Clear a typed value to go back to that.',
  'list.col.head': 'Head thk',
  'list.col.fabricated': 'Fabricated',
  'list.col.checks': 'Still to check',
  'list.col.qty': 'Qty',
  'list.col.basis': 'Compare with',
  'list.col.basisHelp': 'Which of our weights the datasheet and the bid give.',
  'list.col.datasheet': 'Datasheet weight',
  'list.col.datasheetHelp': 'The weight in the client’s process or mechanical datasheet, for one item.',
  'list.col.bid': 'Bid weight',
  'list.col.bidHelp': 'The weight in the vendor’s bid, for one item.',
  'list.col.difference': 'to ours',
  'list.col.group': 'Group',
  'list.col.pds': 'Datasheet no.',
  'list.openItem': 'Open this item',

  // Type names
  'list.kind.column': 'Column',
  'list.kind.vessel-vertical': 'Vert. vessel',
  'list.kind.vessel-horizontal': 'Horiz. vessel',
  'list.kind.reactor': 'Reactor',
  'list.kind.exchanger': 'Exchanger',
  'list.kind.exchangerTema': 'Exch. {tema}',
  'list.kind.tank': 'Tank',
  'list.kind.custom': 'Packaged item',
  'list.kind.sphere': 'Sphere',
  'list.kind.silo': 'Silo',
  'list.kind.hairpin': 'Hairpin exchanger',

  // Checks and messages
  'list.check.none': 'Nothing',
  'list.check.more': '{first} (+{n})',
  'list.check.sizes': 'Fill in the diameter and length',
  'list.check.conditions': 'Fill in the pressure and temperature, or the thickness',
  'list.check.nozzles': 'No nozzles yet',
  'list.check.supports': 'No support yet',
  'list.check.liquid': 'No liquid level yet, so operating is without liquid',
  'list.difference.basis': '{stated} against our {ours} ({kind})',
  'list.difference.none': 'We have no weight to compare with yet.',
  'list.kindNotGiven': 'not given',
  'list.error.tagTwice': 'This tag is used twice',
  'list.error.kind': '"{text}" is not a type of equipment this app knows',
  'list.error.standing': '"{text}": say whether it is vertical or horizontal',
  'list.error.size': '"{text}" is not a size such as 2400 ID x 7200 TL-TL',
  'list.error.pressure': '"{text}" is not a pressure such as 3.5, 3.5 / FV or ATM',
  'list.error.temperature': '"{text}" is not a temperature such as 250 or 250 / -29',
  'list.error.material': '"{text}" is not in the list of plate materials',
  'list.error.group': 'There is no group "{text}" in this project',

  // Totals
  'list.totals': 'Totals by group',
  'list.totals.items': 'Items',
  'list.totals.project': 'Whole project',

  // Paste window
  'list.pasteTitle': 'Paste your equipment list',
  'list.pasteHelp':
    'Copy the rows in Excel, headings included, and paste them here. In the next step you see which column goes where.',
  'list.pasteColumns':
    'Read: tag, service, type, material, ID, length or one size column, design pressure and temperature, corrosion allowance, thickness, weight in the datasheet, weight in the bid, quantity, group, datasheet number. Units in the headings are followed.',
  'list.pasteBox': 'Rows from Excel',
  'list.pasteNext': 'Next',
  'list.pasteCancel': 'Cancel',
} as const;

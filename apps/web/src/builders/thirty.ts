// A nozzle schedule of 30 nozzles as a client's Excel file gives it, for the tests of the nozzle paste (ADR-0141): a
// title, a second heading row with units, sizes in NB, flange words, projections from the centreline.
// Vessel: ID 2400, shell 12, so the outside radius is 2400/2 + 12 = 1212 mm.

const HEAD = [
  ['NOZZLE SCHEDULE', '', '', '', '', '', '', '', ''],
  [
    'Nozzle No.',
    'No. Reqd',
    'Size',
    'Rating',
    'Flange Type',
    'Facing',
    'Service',
    'Sch.',
    'Projection from C/L',
  ],
  ['', '', 'NB', '#', '', '', '', '', 'mm'],
];

/** mark, qty, NB, rating, flange, facing, service, schedule, distance from the centreline. */
const ROWS: readonly (readonly string[])[] = [
  ['N1', '1', '300', '150', 'WNRF', '', 'Feed inlet', '40', '1462'],
  ['N2', '1', '250', '150', 'WNRF', '', 'Vapour outlet', '40', '1412'],
  ['N3', '1', '200', '150', 'WN', 'RF', 'Liquid outlet', '40', '1412'],
  ['N4 A/B', '2', '80', '150', 'WN', 'RF', 'Level gauge', '80', '1412'],
  ['N5', '1', '50', '300', 'WN', 'RTJ', 'Chemical dosing', '160', '1412'],
  ['N6', '1', '50', '300', 'WN RTJ', '', 'Sample', '160', '1412'],
  ['N7', '1', '25', '150', 'SORF', '', 'Vent', '80', '1362'],
  ['N8', '1', '40', '150', 'SO', 'RF', 'Drain', '80', '1362'],
  ['N9', '1', '50', '150', 'LWNRF', '', 'Pressure tapping', '160', ''],
  ['N10', '1', '50', '150', 'LWN', 'RF', 'Temperature', '160', ''],
  ['N11', '1', '100', '150', 'WNRF', '', 'Relief valve', '40', '1412'],
  ['N12', '1', '150', '150', 'WNRF', '', 'Steam out', '40', '1412'],
  ['N13', '1', '65', '150', 'WNRF', '', 'Utility', '40', '1412'],
  ['N14', '1', '80', '300# RTJ', 'WN', '', 'Hot oil in', '80', '1432'],
  ['N15', '1', '80', '300# RTJ', 'WN', '', 'Hot oil out', '80', '1432'],
  ['N16', '1', '50', '150', 'WNRF + BLRF', '', 'Spare', '80', '1412'],
  ['N17', '1', '100', '150', 'WN w/ blind', 'RF', 'Spare', '40', '1412'],
  ['N18', '1', '20', '150', 'WNRF', '', 'Purge', '80', '1362'],
  ['N19', '1', '350', '150', 'WNRF', '', 'Reboiler return', '40', '1462'],
  ['N20', '1', '400', '150', 'WNRF', '', 'To reboiler', '40', '1462'],
  ['N21', '1', '450', '150', 'WNRF', '', 'Side draw', '40', '1462'],
  ['N22', '1', '500', '150', 'WNRF', '', 'Pump suction', '40', '1462'],
  ['N23', '1', '80', '600', 'WNRTJ', '', 'High pressure flush', '160', '1412'],
  ['N24', '1', '150', '300', 'Weld neck, raised face', '', 'Reflux', '40', '1412'],
  ['N25', '1', '50', '150', 'WNFF', '', 'Lined connection', '80', '1412'],
  ['N26', '1', '100', '150', 'LJ', 'FF', 'Cooling water', '40', '1412'],
  ['N27', '1', '50', '1500', 'WNRTJ', '', 'Injection', '160', '1462'],
  ['N28', '1', '50', '150', 'WNRF', '', 'Nitrogen', '80', '1412'],
  ['H1', '1', '200', '150', 'WNRF', '', 'Handhole', '40', '1412'],
  ['M1', '1', '600', '150', 'WNRF', '', 'Manway', '40', '1462'],
];

/** The block as it comes from the clipboard. */
export const THIRTY_NOZZLES = [...HEAD, ...ROWS].map((r) => r.join('\t')).join('\n');

/** What each row must become: mark, qty, NPS, class, type, facing, projection from the shell (distance − 1212). */
export const THIRTY_READ: readonly (readonly [
  mark: string,
  qty: number,
  nps: number,
  cls: number,
  type: string,
  facing: string,
  projection: number | undefined,
])[] = [
  ['N1', 1, 12, 150, 'WN', 'RF', 250],
  ['N2', 1, 10, 150, 'WN', 'RF', 200],
  ['N3', 1, 8, 150, 'WN', 'RF', 200],
  ['N4 A/B', 2, 3, 150, 'WN', 'RF', 200],
  ['N5', 1, 2, 300, 'WN', 'RTJ', 200],
  ['N6', 1, 2, 300, 'WN', 'RTJ', 200],
  ['N7', 1, 1, 150, 'SO', 'RF', 150],
  ['N8', 1, 1.5, 150, 'SO', 'RF', 150],
  ['N9', 1, 2, 150, 'LWN', 'RF', undefined],
  ['N10', 1, 2, 150, 'LWN', 'RF', undefined],
  ['N11', 1, 4, 150, 'WN', 'RF', 200],
  ['N12', 1, 6, 150, 'WN', 'RF', 200],
  ['N13', 1, 2.5, 150, 'WN', 'RF', 200],
  ['N14', 1, 3, 300, 'WN', 'RTJ', 220],
  ['N15', 1, 3, 300, 'WN', 'RTJ', 220],
  ['N16', 1, 2, 150, 'WN', 'RF', 200],
  ['N17', 1, 4, 150, 'WN', 'RF', 200],
  ['N18', 1, 0.75, 150, 'WN', 'RF', 150],
  ['N19', 1, 14, 150, 'WN', 'RF', 250],
  ['N20', 1, 16, 150, 'WN', 'RF', 250],
  ['N21', 1, 18, 150, 'WN', 'RF', 250],
  ['N22', 1, 20, 150, 'WN', 'RF', 250],
  ['N23', 1, 3, 600, 'WN', 'RTJ', 200],
  ['N24', 1, 6, 300, 'WN', 'RF', 200],
  ['N25', 1, 2, 150, 'WN', 'FF', 200],
  ['N26', 1, 4, 150, 'LJ', 'FF', 200],
  ['N27', 1, 2, 1500, 'WN', 'RTJ', 250],
  ['N28', 1, 2, 150, 'WN', 'RF', 200],
  ['H1', 1, 8, 150, 'WN', 'RF', 200],
  ['M1', 1, 24, 150, 'WN', 'RF', 250],
];

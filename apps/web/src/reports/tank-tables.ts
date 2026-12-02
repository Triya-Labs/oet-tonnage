// Tank report tables (PRD §10, §19, KERNEL §19.5, ADR-0079): the kernel's `TankReport` laid out as titled tables
// for the PDF (and any later renderer): course table, bottom, roof, roof structure, curb angle and wind girders,
// access, and the capacity / hydrotest set-up. Values are converted and rounded with core units/; nothing here
// computes a weight (rules/web.md).
import {
  unitLabel,
  type EquipmentReport,
  type Quantity,
  type TankReport,
  type TankReportLine,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { localizeLabel } from '../app/lineLabel';
import { bold, cellText, head, num, pct, type ReportContext, type ReportTable } from './tables';
import type { Cell } from './xlsx/writer';

type Tank = TankReport;

const roofTypeText = (type: Tank['roof']['type']): string => t(`report.tank.roofType.${type}` as StringKey);

/** A value as printed in a text cell with its unit: `20,000 mm`, `1,500 kg/m³`. */
function withUnit(si: number | undefined, q: Quantity, ctx: ReportContext): string {
  if (si === undefined) return '—';
  return `${cellText(num(si, q, ctx))} ${unitLabel(q, ctx.system)}`;
}
const lengthText = (mm: number | undefined, ctx: ReportContext): string => withUnit(mm, 'length', ctx);

function linesTable(title: string, lines: readonly TankReportLine[], ctx: ReportContext): ReportTable {
  const finished = lines.reduce((s, l) => s + l.finishedKg, 0);
  const ordered = lines.reduce((s, l) => s + l.orderedKg, 0);
  return {
    title,
    columns: [
      t('report.col.item'),
      head('report.col.finished', 'itemMass', ctx),
      head('report.col.ordered', 'itemMass', ctx),
      t('report.col.basis'),
    ],
    numeric: [1, 2],
    rows: [
      ...lines.map((l) => [
        localizeLabel(l.label, ctx.system, ctx.rounding),
        num(l.finishedKg, 'itemMass', ctx),
        num(l.orderedKg, 'itemMass', ctx),
        l.basis,
      ]),
      ...(lines.length > 1
        ? [
            [
              bold(t('report.subtotal')),
              num(finished, 'itemMass', ctx, 'bold'),
              num(ordered, 'itemMass', ctx, 'bold'),
              null,
            ] as Cell[],
          ]
        : []),
    ],
  };
}

/** Label / value block. */
function facts(title: string, rows: [StringKey, string | number | Cell | undefined][]): ReportTable {
  return {
    title,
    columns: ['', ''],
    rows: rows.flatMap(([key, v]) => (v === undefined || v === '' ? [] : [[bold(t(key)), v] as Cell[]])),
  };
}

/** Course table: elevations, thickness, plates and mass of each shell course, with totals. */
export function tankCourseTable(tank: Tank, ctx: ReportContext): ReportTable {
  const finished = tank.courses.reduce((s, c) => s + (c.finishedKg ?? 0), 0);
  const ordered = tank.courses.reduce((s, c) => s + (c.orderedKg ?? 0), 0);
  return {
    title: t('report.tank.courses'),
    columns: [
      t('report.tank.col.course'),
      head('report.tank.col.from', 'length', ctx),
      head('report.tank.col.to', 'length', ctx),
      head('report.tank.col.height', 'length', ctx),
      head('report.col.thickness', 'thickness', ctx),
      t('report.tank.col.plates'),
      head('report.col.area', 'area', ctx),
      head('report.col.finished', 'itemMass', ctx),
      head('report.col.ordered', 'itemMass', ctx),
    ],
    numeric: [1, 2, 3, 4, 5, 6, 7, 8],
    rows: [
      ...tank.courses.map((c) => [
        String(c.index + 1),
        num(c.bottomMm, 'length', ctx),
        num(c.topMm, 'length', ctx),
        num(c.heightMm, 'length', ctx),
        num(c.thicknessMm, 'thickness', ctx),
        c.plateCount,
        num(c.areaM2, 'area', ctx),
        num(c.finishedKg, 'itemMass', ctx),
        num(c.orderedKg, 'itemMass', ctx),
      ]),
      [
        bold(t('report.total')),
        null,
        null,
        num(tank.shellHeightMm, 'length', ctx, 'bold'),
        null,
        { v: tank.plateCount, decimals: 0, style: 'bold' },
        num(
          tank.courses.reduce((s, c) => s + c.areaM2, 0),
          'area',
          ctx,
          'bold',
        ),
        num(finished, 'itemMass', ctx, 'bold'),
        num(ordered, 'itemMass', ctx, 'bold'),
      ],
    ],
  };
}

/** Shell summary: diameter, height, plate length, capacity. */
export function tankShellTable(tank: Tank, ctx: ReportContext): ReportTable {
  return facts(t('report.tank.shell'), [
    ['report.tank.diameter', lengthText(tank.diameterMm, ctx)],
    ['report.tank.shellHeight', lengthText(tank.shellHeightMm, ctx)],
    ['report.tank.overallHeight', lengthText(tank.overallHeightMm, ctx)],
    ['report.tank.plateLength', lengthText(tank.plateLengthMm, ctx)],
    ['report.tank.capacity', withUnit(tank.capacityM3, 'volume', ctx)],
  ]);
}

/** Bottom: type, outside diameter, annular ring, sketch plates, lap, and its lines. */
export function tankBottomTables(tank: Tank, ctx: ReportContext): ReportTable[] {
  const g = tank.bottom.geometry;
  const rows: [StringKey, string | number | Cell | undefined][] = [
    ['report.tank.bottomType', t(`report.tank.bottomType.${tank.bottom.type}` as StringKey)],
    ['report.tank.bottomOd', lengthText(g.outsideDiameterMm, ctx)],
    [
      'report.tank.annular',
      g.annular
        ? `${lengthText(g.annular.widthMm, ctx)} × ${withUnit(g.annular.thicknessMm, 'thickness', ctx)}`
        : t('report.none'),
    ],
    [
      'report.tank.sketchPlates',
      `Ø ${lengthText(g.sketch.diameterMm, ctx)} × ${withUnit(g.sketch.thicknessMm, 'thickness', ctx)}`,
    ],
    ['report.tank.lap', `${cellText(pct(g.lapPct))} %`],
  ];
  if (g.upper)
    rows.push([
      'report.tank.upperFloor',
      `Ø ${lengthText(g.upper.diameterMm, ctx)} × ${withUnit(g.upper.thicknessMm, 'thickness', ctx)}`,
    ]);
  const out = [facts(t('report.tank.bottom'), rows)];
  if (tank.bottom.lines.length) out.push(linesTable('', tank.bottom.lines, ctx));
  return out;
}

/** Roof: type, thickness, edge diameter, rise, areas, lap, and its lines. */
export function tankRoofTables(tank: Tank, ctx: ReportContext): ReportTable[] {
  const g = tank.roof.geometry;
  const area = (v: number | undefined) => (v === undefined ? undefined : withUnit(v, 'area', ctx));
  const out = [
    facts(t('report.tank.roof'), [
      ['report.tank.roofKind', roofTypeText(tank.roof.type)],
      ['report.col.thickness', withUnit(g.thicknessMm, 'thickness', ctx)],
      ['report.tank.edgeDiameter', lengthText(g.edgeDiameterMm, ctx)],
      ['report.tank.rise', g.riseMm === undefined ? undefined : lengthText(g.riseMm, ctx)],
      ['report.tank.slant', g.slantLengthMm === undefined ? undefined : lengthText(g.slantLengthMm, ctx)],
      ['report.tank.coveredArea', area(g.areaM2)],
      ['report.tank.plateArea', area(g.plateAreaM2)],
      ['report.tank.lap', `${cellText(pct(g.lapPct))} %`],
    ]),
  ];
  if (tank.roof.lines.length) out.push(linesTable('', tank.roof.lines, ctx));
  return out;
}

/** Supported-roof rafters, girders and columns: section, count, length and mass. */
export function tankStructureTable(tank: Tank, ctx: ReportContext): ReportTable | undefined {
  const s = tank.structure;
  if (!s.members.length && !s.lines.length) return undefined;
  const kg = s.lines.reduce((sum, l) => sum + l.finishedKg, 0);
  return {
    title: t('report.tank.structure'),
    columns: [
      t('report.col.item'),
      t('report.col.spec'),
      t('report.field.qty'),
      head('report.col.length', 'length', ctx),
      head('report.col.finished', 'itemMass', ctx),
    ],
    numeric: [2, 3, 4],
    rows: [
      ...s.members.map((m) => [
        t(`report.tank.member.${m.part}` as StringKey),
        m.sectionId,
        m.count,
        num(m.lengthMm, 'length', ctx),
        num(m.finishedKg, 'itemMass', ctx),
      ]),
      ...(s.members.length
        ? [[bold(t('report.subtotal')), null, null, null, num(kg, 'itemMass', ctx, 'bold')] as Cell[]]
        : []),
    ],
  };
}

/** Curb angle and wind girders: section, elevation and mass. */
export function tankGirdersTable(tank: Tank, ctx: ReportContext): ReportTable | undefined {
  const g = tank.girders;
  if (!g.curbAngle && !g.wind.length) return undefined;
  const rows: Cell[][] = [];
  if (g.curbAngle)
    rows.push([
      t('report.tank.curbAngle'),
      num(tank.shellHeightMm, 'length', ctx),
      g.curbAngle.sectionId,
      num(g.curbAngle.finishedKg, 'itemMass', ctx),
    ]);
  for (const w of g.wind)
    rows.push([
      `${t('report.tank.windGirder')} ${w.index + 1}`,
      num(w.elevationMm, 'length', ctx),
      w.builtUp ? t('report.tank.builtUp') : (w.sectionId ?? t('report.tank.defaultSection')),
      num(w.finishedKg, 'itemMass', ctx),
    ]);
  const kg = g.lines.reduce((s, l) => s + l.finishedKg, 0);
  if (g.lines.length > 1)
    rows.push([bold(t('report.subtotal')), null, null, num(kg, 'itemMass', ctx, 'bold')]);
  return {
    title: t('report.tank.girders'),
    columns: [
      t('report.col.item'),
      head('report.tank.col.elevation', 'length', ctx),
      t('report.col.spec'),
      head('report.col.finished', 'itemMass', ctx),
    ],
    numeric: [1, 3],
    rows,
  };
}

/** Stairway or ladder, roof handrail and platforms with their basis. */
export function tankAccessTable(tank: Tank, ctx: ReportContext): ReportTable | undefined {
  if (!tank.access.lines.length) return undefined;
  return linesTable(t('report.tank.access'), tank.access.lines, ctx);
}

/** Capacity and the hydrotest set-up in force (PRD §10): what the liquid rows below were computed from. */
export function tankHydrotestTable(rep: EquipmentReport, ctx: ReportContext): ReportTable | undefined {
  const tank = rep.tank;
  if (!tank) return undefined;
  const h = tank.hydrotest;
  const fill = (f: 'full' | 'none' | 'level') => t(`report.tank.fill.${f}` as StringKey);
  const rows: [StringKey, string | number | Cell | undefined][] = [
    ['report.tank.capacity', withUnit(tank.capacityM3, 'volume', ctx)],
    ['report.tank.shopFill', fill(h.shopFill)],
    ['report.tank.siteFill', fill(h.siteFill)],
    ['report.tank.testLevel', h.siteFill === 'level' ? lengthText(h.levelMm, ctx) : undefined],
    [
      'report.tank.testDensity',
      h.densityOverride === undefined ? undefined : withUnit(h.densityOverride, 'density', ctx),
    ],
    [
      'report.tank.testWaterOverride',
      h.waterWeightOverride === undefined ? undefined : withUnit(h.waterWeightOverride, 'itemMass', ctx),
    ],
  ];
  tank.liquids.forEach((l, i) => {
    const level =
      l.levelMm !== undefined
        ? lengthText(l.levelMm, ctx)
        : l.levelPct !== undefined
          ? `${cellText(pct(l.levelPct))} %`
          : t('report.tank.full');
    rows.push([
      'report.tank.liquid',
      `${i + 1}: ${t('report.tank.level')} ${level}, ${withUnit(l.density, 'density', ctx)}`,
    ]);
  });
  return facts(t('report.tank.hydrotest'), rows);
}

/** All tank section tables of a report in print order (empty for anything but a tank). */
export function tankTables(rep: EquipmentReport, ctx: ReportContext): ReportTable[] {
  const tank = rep.tank;
  if (!tank) return [];
  return [
    tankShellTable(tank, ctx),
    tankCourseTable(tank, ctx),
    ...tankBottomTables(tank, ctx),
    ...tankRoofTables(tank, ctx),
    ...[tankStructureTable(tank, ctx), tankGirdersTable(tank, ctx), tankAccessTable(tank, ctx)].filter(
      (x): x is ReportTable => x !== undefined,
    ),
  ];
}

// M7 item 14 (ADR-0096): every report table, the BOM CSV and the project tables print the project's units.
// A table cell or heading in a metric unit in an imperial project is a bug; the kernel's `basis` text is the one
// deliberate exception (it is SI so a checker can recompute from the stored values, KERNEL §11).
import { describe, expect, it } from 'vitest';
import { fixtureReports, fixtureTankReport } from './__fixtures__/project';
import {
  appendixTables,
  bomTables,
  cellText,
  equipmentHeaderTable,
  flatBomTable,
  insulationTable,
  liquidsTable,
  mtoFamilyTable,
  mtoSpecTable,
  nozzleTable,
  projectEquipmentTable,
  subCategoryTable,
  softItemsTable,
  weightsTable,
  type ReportContext,
  type ReportTable,
} from './tables';
import { tankTables } from './tank-tables';
import { bomCsv } from './workbooks';

const IMPERIAL: ReportContext = { system: 'imperial', familyNames: { cs: 'Carbon steel' } };
const METRIC: ReportContext = { system: 'metric', familyNames: { cs: 'Carbon steel' } };
// A metric unit as a word: `(kg)`, `12 mm`, `kg/m²`; `t` alone is a letter, so only the tonne after a digit counts.
const METRIC_UNIT = /(^|[\s(/])(mm|kg|m²|m³|kg\/m|kg\/m²|kg\/m³)(?=[\s,.;:)/\]]|$)|\d t\b/;

/** Headings and cells as printed, leaving out the Basis column (SI by design). */
function printed(tables: readonly (ReportTable | undefined)[]): string[] {
  const out: string[] = [];
  for (const tb of tables) {
    if (!tb) continue;
    if (tb.title) out.push(tb.title);
    out.push(...tb.columns);
    const basis = tb.columns.findIndex((c) => /^basis$/i.test(c));
    for (const row of tb.rows)
      row.forEach((cell, i) => {
        if (i !== basis) out.push(cellText(cell));
      });
  }
  return out.filter((s) => s !== '');
}

function everyTable(ctx: ReportContext): ReportTable[] {
  const { equipment, project_ } = fixtureReports();
  const tank = fixtureTankReport();
  const tables: (ReportTable | undefined)[] = [];
  for (const rep of [...equipment, tank.report]) {
    tables.push(
      equipmentHeaderTable(rep),
      weightsTable(rep.weights, 'totalMass', ctx),
      liquidsTable(rep, ctx),
      insulationTable(rep, ctx),
      nozzleTable(rep, ctx),
      flatBomTable(rep, ctx, true),
      mtoFamilyTable(rep.mto, ctx),
      mtoSpecTable(rep.mto, ctx),
      ...bomTables(rep, ctx),
      ...appendixTables(rep),
    );
  }
  tables.push(
    ...tankTables(tank.report, ctx),
    projectEquipmentTable(project_, ctx),
    subCategoryTable(project_, ctx),
    softItemsTable(project_, ctx),
  );
  return tables.filter((x): x is ReportTable => x !== undefined);
}

describe('imperial reports', () => {
  it('has no metric unit in any heading or cell of any table', () => {
    const offenders = printed(everyTable(IMPERIAL)).filter((s) => METRIC_UNIT.test(s));
    expect(offenders).toEqual([]);
  });

  it('the same check finds metric units in the metric tables (the pattern is not vacuous)', () => {
    const hits = printed(everyTable(METRIC)).filter((s) => METRIC_UNIT.test(s));
    expect(hits.length).toBeGreaterThan(10);
  });

  it('labels weights in lb and the BOM CSV columns in lb, with the converted values', () => {
    const { equipment } = fixtureReports();
    const csv = bomCsv(equipment, IMPERIAL);
    const header = csv.replace('﻿', '').split('\r\n')[0]!;
    expect(header).toMatch(/\(lb\)/);
    expect(header).not.toMatch(/\(kg\)/);
    expect(printed([weightsTable(equipment[0]!.weights, 'totalMass', IMPERIAL)]).join(' ')).toMatch(
      /\(lb\)|sh tn/,
    );
  });
});

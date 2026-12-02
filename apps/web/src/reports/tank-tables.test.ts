// Tank report tables (PRD §19, ADR-0079): the kernel's tank report laid out as tables. Values are the kernel's,
// converted by units/; expectations are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import { fixtureReports, fixtureTankReport } from './__fixtures__/project';
import { cellText, type ReportContext } from './tables';
import { tankCourseTable, tankHydrotestTable, tankTables } from './tank-tables';

const CTX: ReportContext = { system: 'metric', familyNames: { cs: 'Carbon steel' } };
const text = (row: unknown[]): string[] => row.map((c) => cellText(c as never, false));

describe('tank tables', () => {
  const { report } = fixtureTankReport();
  const tank = report.tank!;

  it('prints the course table with elevations, plates and a total row', () => {
    const table = tankCourseTable(tank, CTX);
    // Elevations 0 → 2000 → 4000 → 5500 mm; 4 plates per course (π·Dm / 8000 = 3.93 → 4), 12 in all.
    expect(table.rows.map((r) => text(r).slice(0, 6))).toEqual([
      ['1', '0', '2000', '2000', '10.0', '4'],
      ['2', '2000', '4000', '2000', '8.0', '4'],
      ['3', '4000', '5500', '1500', '6.0', '4'],
      ['Total', '', '', '5500', '', '12'],
    ]);
    // Mid-surface areas: π × Dm × h = π × 10.010 × 2.000 = 62.89 m² for the first course.
    expect(text(table.rows[0]!)[6]).toBe('62.89');
    // The masses are the evaluated lines', summed: the total row equals the per-course sum.
    const kg = tank.courses.reduce((s, c) => s + c.finishedKg!, 0);
    expect(Number(text(table.rows[3]!)[7])).toBeCloseTo(kg, 0);
  });

  it('prints the sections in order: shell, courses, bottom, roof, girders, access', () => {
    const titles = tankTables(report, CTX).map((tb) => tb.title);
    expect(titles.filter(Boolean)).toEqual([
      'Shell',
      'Shell courses (bottom course first)',
      'Bottom',
      'Roof',
      'Curb angle and wind girders',
      'Stairs, ladders and platforms',
    ]);
  });

  it('lists the wind girders by elevation, with the default section when none is entered', () => {
    const girders = tankTables(report, CTX).find((tb) => tb.title === 'Curb angle and wind girders')!;
    expect(girders.rows.map((r) => text(r).slice(0, 3))).toEqual([
      ['Wind girder 1', '3000', 'Default (IS 803)'],
      ['Wind girder 2', '5500', 'Default (IS 803)'],
    ]);
    // No girder line was evaluated here (no section dataset in the fixture): the mass is left blank, never 0.
    expect(girders.rows.every((r) => r[3] === null)).toBe(true);
  });

  it('states the capacity and the hydrotest set-up', () => {
    const t = tankHydrotestTable(report, CTX)!;
    const rows = t.rows.map((r) => text(r));
    // π/4 × 10² × 5.5 = 431.969 m³ to the top of the shell.
    expect(rows).toContainEqual(['Capacity to top of shell', '431.969 m³']);
    expect(rows).toContainEqual(['Shop test', 'None']);
    expect(rows).toContainEqual(['Site test', 'Full']);
    expect(rows.some((r) => r[0] === 'Operating liquid' && r[1]!.includes('level 3,000 mm'))).toBe(true);
  });

  it('gives nothing for a vessel', () => {
    expect(tankTables(fixtureReports().equipment[0]!, CTX)).toEqual([]);
    expect(tankHydrotestTable(fixtureReports().equipment[0]!, CTX)).toBeUndefined();
  });

  it('prints imperial lengths in feet and inches units of the display system', () => {
    const imperial = tankCourseTable(tank, { system: 'imperial' });
    expect(imperial.columns[3]).toContain('in');
  });
});

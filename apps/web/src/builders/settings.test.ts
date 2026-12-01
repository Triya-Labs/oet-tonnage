// Settings tab model (ADR-0033): only what differs from the project is stored; keys are removed, never null.
import { DEFAULT_ALLOWANCE_MATRIX, type Equipment, type ProjectSettings } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  allowanceColumns,
  allowanceRows,
  formDefaultColumns,
  formDefaultRows,
  formatPercent,
  normalisePad,
  nozzleRulesColumns,
  nozzleRulesRow,
  parsePercent,
  ruleMatrixColumns,
  ruleMatrixRows,
  setAllowanceRow,
  setFormDefault,
  setNozzleRules,
  setRuleRow,
  type AllowanceRow,
  type FormDefaultRow,
  type NozzleRulesRow,
  type RuleMatrixRow,
} from './settings';

const flags = { fabrication: true, empty: true, operating: true, shopHydro: true, siteHydro: true };
const project = {
  ruleMatrix: Object.fromEntries(
    ['pressure', 'nozzle', 'tray-site'].map((r) => [r, { ...flags }]),
  ) as unknown as ProjectSettings['ruleMatrix'],
  allowanceMatrix: DEFAULT_ALLOWANCE_MATRIX as ProjectSettings['allowanceMatrix'],
  cutoutDeduction: true,
  padRule: { odFactor: 2, thicknessMode: 'shell' },
} as unknown as ProjectSettings;
const equipment = (over: Partial<Equipment> = {}): Equipment =>
  ({ id: 'q', tag: 'V-1', ...over }) as Equipment;

describe('form defaults', () => {
  it('one row per form; overriding stores the spec, clearing removes the key and the empty object', () => {
    expect(formDefaultRows(equipment()).map((r) => r.id)).toEqual([
      'plate',
      'forging',
      'pipe',
      'tube',
      'fitting',
      'bolting',
      'section',
      'casting',
    ]);
    const a = setFormDefault(equipment(), 'plate', 'sa-240-316');
    expect(a.formDefaultsOverride).toEqual({ plate: 'sa-240-316' });
    expect(formDefaultRows(a)[0]).toEqual({ id: 'plate', specId: 'sa-240-316' });
    const b = setFormDefault(a, 'plate', undefined);
    expect(b).not.toHaveProperty('formDefaultsOverride');
  });
  const specs = [
    {
      id: 'p1',
      name: 'Plate 1',
      familyId: 'f',
      form: 'plate' as const,
      aliases: ['CS'],
      scope: 'builtin' as const,
    },
    {
      id: 'p2',
      name: 'Pipe 1',
      familyId: 'f',
      form: 'pipe' as const,
      aliases: [],
      scope: 'builtin' as const,
    },
  ];
  const col = (id: string) =>
    formDefaultColumns({ specs, project: { plate: 'p1', pipe: 'p2' } }).find(
      (c) => c.id === id,
    ) as Column<FormDefaultRow>;
  it('shows the project default, validates the form of the chosen spec', () => {
    expect(col('project').get({ id: 'pipe' })).toBe('Pipe 1');
    expect(col('project').get({ id: 'tube' })).toBe('—');
    expect(formatCell(col('override'), { id: 'plate' })).toBe('Project default');
    expect(formatCell(col('override'), { id: 'plate', specId: 'p1' })).toBe('Plate 1');
    expect(validateCell(col('override'), { id: 'pipe', specId: 'p1' }, [])).toMatch(
      /plate spec.*pipe default needs a pipe spec/,
    );
    expect(validateCell(col('override'), { id: 'plate', specId: 'p1' }, [])).toBeUndefined();
    expect(col('override').set!({ id: 'plate', specId: 'p1' }, null)).toEqual({ id: 'plate' });
    expect(parseCell(col('override'), 'cs', { id: 'plate' })).toEqual({ ok: true, value: 'p1' });
  });
});

describe('allowance overrides', () => {
  it('stores the overridden cells per category and prunes empty ones', () => {
    const a = setAllowanceRow(equipment(), 'nozzle', { datasheet: 0.2 });
    expect(a.allowanceOverride).toEqual({ nozzle: { datasheet: 0.2 } });
    const b = setAllowanceRow(a, 'support', { detailed: 0.05, datasheet: 0 });
    expect(b.allowanceOverride).toEqual({
      nozzle: { datasheet: 0.2 },
      support: { detailed: 0.05, datasheet: 0 },
    });
    expect(allowanceRows(b).find((r) => r.id === 'support')?.cells).toEqual({ detailed: 0.05, datasheet: 0 });
    const c = setAllowanceRow(setAllowanceRow(b, 'nozzle', {}), 'support', {});
    expect(c).not.toHaveProperty('allowanceOverride');
  });
  const cols = allowanceColumns({ project: DEFAULT_ALLOWANCE_MATRIX as ProjectSettings['allowanceMatrix'] });
  const col = (id: string) => cols.find((c) => c.id === id) as Column<AllowanceRow>;
  it('cells are percentages stored as fractions; empty inherits', () => {
    const row: AllowanceRow = { id: 'nozzle', cells: {} };
    expect(parseCell(col('datasheet'), '12.5 %', row)).toEqual({ ok: true, value: 0.125 });
    expect(parseCell(col('datasheet'), '', row)).toEqual({ ok: true, value: null });
    expect(parseCell(col('datasheet'), 'lots', row)).toMatchObject({ ok: false });
    const set = col('datasheet').set!(row, 0.125) as AllowanceRow;
    expect(set.cells).toEqual({ datasheet: 0.125 });
    expect(formatCell(col('datasheet'), set)).toBe('12.5');
    expect(formatCell(col('detailed'), set)).toBe('—');
    expect((col('datasheet').set!(set, null) as AllowanceRow).cells).toEqual({});
    expect(col('datasheet').validate!(1.5, row, [])).toBe('Use 0 to 100 %.');
  });
  it('shows the project values in maturity order', () => {
    const text = col('project').get({ id: 'pressure', cells: {} }) as string;
    const [d, p, det, v] = (['datasheet', 'preliminary', 'detailed', 'vendor-verified'] as const).map((m) =>
      formatPercent(DEFAULT_ALLOWANCE_MATRIX.pressure[m]),
    );
    expect(text).toBe(`${d} · ${p} · ${det} · ${v}`);
  });
  it('parsePercent / formatPercent', () => {
    expect(parsePercent('5')).toEqual({ ok: true, value: 0.05 });
    expect(parsePercent('0,5%')).toEqual({ ok: true, value: 0.005 });
    expect(formatPercent(0.0525)).toBe('5.25');
  });
});

describe('rule-matrix rows', () => {
  it('views the project row until the equipment owns one; removing it restores the project row', () => {
    const base = ruleMatrixRows(equipment(), project.ruleMatrix);
    expect(base.find((r) => r.id === 'nozzle')).toEqual({ id: 'nozzle', overridden: false, flags });
    const own = { ...flags, siteHydro: false };
    const e = setRuleRow(equipment(), 'nozzle', own);
    expect(e.settingsOverride).toEqual({ ruleMatrix: { nozzle: own } });
    expect(ruleMatrixRows(e, project.ruleMatrix).find((r) => r.id === 'nozzle')).toEqual({
      id: 'nozzle',
      overridden: true,
      flags: own,
    });
    expect(setRuleRow(e, 'nozzle', undefined)).not.toHaveProperty('settingsOverride');
  });
  it('keeps other settings overrides when the last rule row goes', () => {
    const e = setRuleRow(equipment({ settingsOverride: { cutoutDeduction: false } }), 'pressure', flags);
    expect(setRuleRow(e, 'pressure', undefined).settingsOverride).toEqual({ cutoutDeduction: false });
  });
  const cols = ruleMatrixColumns();
  const col = (id: string) => cols.find((c) => c.id === id) as Column<RuleMatrixRow>;
  it('editing a flag overrides the row with the other flags copied', () => {
    const row: RuleMatrixRow = { id: 'nozzle', overridden: false, flags };
    const next = col('siteHydro').set!(row, false) as RuleMatrixRow;
    expect(next).toEqual({ id: 'nozzle', overridden: true, flags: { ...flags, siteHydro: false } });
    expect(col('overridden').set!(next, false)).toMatchObject({ overridden: false });
    expect(cols.map((c) => c.id)).toEqual([
      'row',
      'overridden',
      'fabrication',
      'empty',
      'operating',
      'shopHydro',
      'siteHydro',
    ]);
  });
});

describe('nozzle rules', () => {
  it('views the project rule, stores only differences', () => {
    const row = nozzleRulesRow(equipment(), project);
    expect(row).toEqual({
      id: 'nozzle-rules',
      cutout: 'project',
      padOverridden: false,
      pad: { odFactor: 2, thicknessMode: 'shell' },
    });
    expect(setNozzleRules(equipment(), row)).not.toHaveProperty('settingsOverride');
    const keep = setNozzleRules(equipment(), { ...row, cutout: 'keep' });
    expect(keep.settingsOverride).toEqual({ cutoutDeduction: false });
    const padded = setNozzleRules(keep, {
      ...row,
      cutout: 'deduct',
      padOverridden: true,
      pad: { odFactor: 1.5, thicknessMode: 'fixed', fixedMm: 12 },
    });
    expect(padded.settingsOverride).toEqual({
      cutoutDeduction: true,
      padRule: { odFactor: 1.5, thicknessMode: 'fixed', fixedMm: 12 },
    });
    expect(nozzleRulesRow(padded, project)).toMatchObject({ cutout: 'deduct', padOverridden: true });
    // Back to the project: both keys go, other overrides stay.
    const other = equipment({
      settingsOverride: { weldMetalPct: 0.03, padRule: { odFactor: 3, thicknessMode: 'shell' } },
    });
    expect(setNozzleRules(other, { ...row }).settingsOverride).toEqual({ weldMetalPct: 0.03 });
  });
  it('a fixed thickness is only kept in fixed mode', () => {
    expect(normalisePad({ odFactor: 2, thicknessMode: 'shell', fixedMm: 9 })).toEqual({
      odFactor: 2,
      thicknessMode: 'shell',
    });
  });
  const cols = nozzleRulesColumns({ unitSystem: 'metric', project });
  const col = (id: string) => cols.find((c) => c.id === id) as Column<NozzleRulesRow>;
  const row = nozzleRulesRow(equipment(), project);
  it('editing a pad cell gives the equipment its own pad rule', () => {
    const a = col('padOdFactor').set!(row, 1.8) as NozzleRulesRow;
    expect(a).toMatchObject({ padOverridden: true, pad: { odFactor: 1.8, thicknessMode: 'shell' } });
    const fixed = col('padMode').set!(a, 'fixed') as NozzleRulesRow;
    expect(fixed.pad).toEqual({ odFactor: 1.8, thicknessMode: 'fixed', fixedMm: 10 });
    expect(
      validateCell(
        col('padFixed'),
        { ...fixed, pad: { ...fixed.pad, fixedMm: undefined } } as NozzleRulesRow,
        [],
      ),
    ).toBeDefined();
    expect(col('padMode').set!(fixed, 'shell')).toMatchObject({ pad: { thicknessMode: 'shell' } });
    expect((col('padMode').set!(fixed, 'shell') as NozzleRulesRow).pad).not.toHaveProperty('fixedMm');
    expect(validateCell(col('padFixed'), { ...row, pad: { ...row.pad } }, [])).toBeUndefined();
  });
  it('cut-out choices read project / deduct / keep', () => {
    expect(formatCell(col('cutout'), row)).toBe('Project (Deduct)');
    expect(parseCell(col('cutout'), 'no', row)).toEqual({ ok: true, value: 'keep' });
    expect(col('cutout').set!(row, 'keep')).toMatchObject({ cutout: 'keep' });
    expect(parseCell(col('padOdFactor'), '1,5', row)).toEqual({ ok: true, value: 1.5 });
  });
});

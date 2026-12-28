// Spreadsheet-style formulas (docs/KERNEL.md §10, §10.1, ADR-0129).
import { describe, expect, it } from 'vitest';
import {
  evaluateExpression,
  expressionToFormula,
  formulaToExpression,
  parseExpression,
  printExpression,
  type FormulaName,
} from '../../src/expr';

const NAMES: FormulaName[] = [
  { name: 'Shell_ID', label: 'Shell ID' },
  { name: 'Shell_t', label: 'Shell thickness' },
  { name: 'Shell', label: 'Shell' },
  { name: 'Width', label: 'Width' },
  { name: 'Sum', label: 'Sum' },
  { name: 'Riser_dia_2', label: 'Riser dia 2' },
];
const SCOPE = { Shell_ID: 2400, Shell_t: 16, Shell: 1, Width: 300, Sum: 7, Riser_dia_2: 200 };

const value = (text: string): number => {
  const r = formulaToExpression(text, NAMES);
  if (!r.ok) throw new Error(r.message);
  const v = evaluateExpression(r.expression, SCOPE);
  expect(v.diagnostics).toEqual([]);
  return v.value;
};
const error = (text: string) => {
  const r = formulaToExpression(text, NAMES);
  return r.ok ? undefined : r;
};

describe('formulaToExpression', () => {
  it('reads names with spaces, in any case, the longest first', () => {
    expect(formulaToExpression('=Shell ID - 60', NAMES)).toEqual({
      ok: true,
      expression: 'Shell_ID - 60',
      names: ['Shell_ID'],
    });
    expect(value('=shell  id-60')).toBe(2340);
    expect(value('Shell ID/2 + Shell')).toBe(1201);
    expect(value('=Riser dia 2*2')).toBe(400);
    // A size called like a function is the size unless a bracket follows.
    expect(value('=Sum + SUM(1, 2)')).toBe(10);
  });

  it('reads what a spreadsheet writes: PI(), %, <>, = in IF, semicolons', () => {
    expect(value('=PI()*2')).toBeCloseTo(6.283185307, 9);
    expect(value('=Shell ID*10%')).toBe(240);
    expect(value('=300/10%')).toBe(3000); // 300 / 0.1
    expect(value('=IF(Width=300; 4; 2)')).toBe(4);
    expect(value('=If(Width<>300, 4, 2)')).toBe(2);
    expect(value('=IF(AND(Width>=300, Shell ID>3000), 1, 0)')).toBe(0);
    expect(value('=IF(OR(Width>=300, Shell ID>3000), 1, 0)')).toBe(1);
    expect(value('=IF(NOT(Width>300), 1, 0)')).toBe(1);
  });

  it('says which words are not a size, and what is not finished', () => {
    expect(error('=Shel ID - 60')).toMatchObject({ code: 'expr.unknown-identifier', unknown: 'Shel ID' });
    expect(error('=VLOOKUP(1, 2)')).toMatchObject({ code: 'expr.unknown-function' });
    expect(error('=Shell ID -')).toMatchObject({ code: 'expr.syntax' });
    expect(error('=')).toMatchObject({ code: 'expr.empty' });
    expect(error('=AND(Width>1)')).toMatchObject({ code: 'expr.syntax' });
    expect(error('=IF(Width, 1, 2)')).toMatchObject({ code: 'expr.if-needs-comparison' });
    expect(error('=Shell IDx')).toMatchObject({ unknown: 'IDx' });
  });

  it('shows a stored expression as the formula, and reads it back the same', () => {
    for (const [expression, shown] of [
      ['Shell_ID - 60', '=Shell ID - 60'],
      ['PI*Shell_ID', '=PI()*Shell ID'],
      ['if(and(Width == 300, Shell_t != 1), roundup(Width/7, 1), max(1, 2))', undefined],
      ['ceil(Width/7)', '=CEILING(Width/7)'],
      ['Sum + sum(1, 2)', '=Sum + SUM(1, 2)'],
    ] as const) {
      const text = expressionToFormula(expression, NAMES);
      if (shown) expect(text).toBe(shown);
      const back = formulaToExpression(text, NAMES);
      expect(back.ok && back.expression).toBe(expression.replace('ceil(', 'ceiling('));
    }
  });
});

describe('spreadsheet functions', () => {
  it.each([
    ['ROUNDUP(12.31, 0)', 13],
    ['ROUNDUP(-12.31, 0)', -13], // away from zero, as in Excel
    ['ROUNDUP(123.41, 1)', 123.5],
    ['ROUNDUP(2341, -2)', 2400],
    ['ROUNDUP(2.1*10, 0)', 21], // 21.000000000000004 in floating point is 21
    ['ROUNDDOWN(12.99, 0)', 12],
    ['ROUNDDOWN(-12.99, 0)', -12],
    ['ROUND(12.345, 2)', 12.35],
    ['ROUND(2.5)', 3],
    ['CEILING(2341, 50)', 2350],
    ['CEILING(2350, 50)', 2350],
    ['CEILING(0.3, 0.1)', 0.3],
    ['FLOOR(2341, 50)', 2300],
    ['FLOOR(12.9)', 12],
    ['INT(-1.5)', -2],
    ['MOD(17, 5)', 2],
    ['MOD(-1, 5)', 4], // the sign of the divisor, as in Excel
    ['POWER(3, 2)', 9],
    ['SUM(1, 2, 3)', 6],
    ['AVERAGE(1, 2, 6)', 3],
    ['SIN(RADIANS(30))', 0.5],
    ['COS(RADIANS(60))', 0.5],
    ['TAN(RADIANS(45))', 1],
    ['DEGREES(ATAN(1))', 45],
    ['DEGREES(ASIN(0.5))', 30],
    ['DEGREES(ACOS(0.5))', 60],
  ])('%s = %d', (text, want) => {
    expect(value(text)).toBeCloseTo(want, 9);
  });

  it('reports impossible values instead of returning a number', () => {
    for (const e of ['mod(1, 0)', 'ceiling(5, 0)', 'power(0, -1)'])
      expect(evaluateExpression(e, {}).diagnostics[0]?.code).toBe('expr.division-by-zero');
    expect(evaluateExpression('asin(2)', {}).diagnostics[0]?.code).toBe('expr.domain');
  });

  it('keeps a stored input that has the name of a later function', () => {
    const r = parseExpression('sum + 1', { names: ['sum'] });
    expect(r.ok && evaluateExpression(r.expr, { sum: 4 }).value).toBe(5);
  });

  it('prints labels in place of identifiers', () => {
    const r = parseExpression('Shell_ID - 60');
    if (!r.ok) throw new Error();
    expect(printExpression(r.expr, { labels: { Shell_ID: 'Shell ID' } })).toBe('Shell ID - 60');
  });
});

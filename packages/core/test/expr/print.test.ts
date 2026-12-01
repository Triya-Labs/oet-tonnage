import { describe, expect, it } from 'vitest';
import { formatExprNumber, parseExpression, printBasis, printExpression } from '../../src/index';

// Printer for KERNEL §10/§11: canonical ASCII form, the form with input values substituted, and the
// one-line basis `name = expression = substituted = value` that a checker can redo on a calculator.

function parsed(src: string) {
  const r = parseExpression(src);
  if (!r.ok) throw new Error(r.diagnostics[0]?.message);
  return r.expr;
}

describe('printExpression', () => {
  it.each([
    ['D_shell/2+50', 'D_shell/2 + 50'],
    ['  a  *  b  ', 'a*b'],
    ['a × b ÷ c − d', 'a*b/c - d'],
    ['-2^2', '-2^2'],
    ['2^-1', '2^-1'],
    ['a*-b', 'a*-b'],
    ['a - -b', 'a - -b'],
    ['((a+b))', '((a + b))'],
    ['max( a ,b,c )', 'max(a, b, c)'],
    ['if(D>=1000,8,4)', 'if(D >= 1000, 8, 4)'],
    ['if(a==b,1,0)+if(a!=b,1,0)', 'if(a == b, 1, 0) + if(a != b, 1, 0)'],
    ['1e3 + .5 + 2.50', '1000 + 0.5 + 2.5'],
    ['3.14159265358979', '3.14159265358979'],
    ['1e-7', '1e-7'],
    ['1e21', '1e+21'],
    ['PI/4*D^2', 'PI/4*D^2'],
  ])('%j → %j', (src, expected) => {
    expect(printExpression(parsed(src))).toBe(expected);
  });

  it('substitutes input values, bracketing negatives so the result recomputes', () => {
    const e = parsed('D_shell/2 + 50');
    expect(printExpression(e, { values: { D_shell: 3000 } })).toBe('3000/2 + 50');
    // x = −3: x^2 must print as (−3)^2 = 9, not -3^2; a - x as a - (-3).
    expect(printExpression(parsed('x^2 + a - x'), { values: { x: -3, a: 1 } })).toBe('(-3)^2 + 1 - (-3)');
    // PI stays PI (every calculator has π); unknown names stay as names.
    expect(printExpression(parsed('PI*D + q'), { values: { D: 3012 } })).toBe('PI*3012 + q');
  });

  it('prints substituted values to 10 significant figures, without float noise', () => {
    // 0.1 + 0.2 = 0.30000000000000004 → 0.3; 1/3 → 0.3333333333.
    expect(printExpression(parsed('a + b'), { values: { a: 0.1 + 0.2, b: 1 / 3 } })).toBe(
      '0.3 + 0.3333333333',
    );
  });
});

describe('formatExprNumber', () => {
  it.each([
    [1550, '1550'],
    [0, '0'],
    [-0, '0'],
    [-12.5, '-12.5'],
    [0.1 + 0.2, '0.3'],
    [7068583.470577034, '7068583.471'],
    [2 / 3, '0.6666666667'],
    [1e-7, '1e-7'],
    [123456789012, '123456789000'],
    [Number.NaN, 'NaN'],
  ])('%d → %j', (n, s) => {
    expect(formatExprNumber(n)).toBe(s);
  });
});

describe('printBasis', () => {
  it('reproduces the KERNEL §10 example with the substituted step', () => {
    // 3000/2 + 50 = 1500 + 50 = 1550.
    expect(printBasis('w', parsed('D_shell/2 + 50'), { D_shell: 3000 })).toBe(
      'w = D_shell/2 + 50 = 3000/2 + 50 = 1550',
    );
  });

  it('drops steps that would repeat the previous one', () => {
    // A literal: nothing to substitute, nothing to compute.
    expect(printBasis('t', parsed('12'), {})).toBe('t = 12');
    // No inputs: expression, then value.
    expect(printBasis('a', parsed('2*50'), {})).toBe('a = 2*50 = 100');
    // A bare input: substitution equals the value.
    expect(printBasis('d', parsed('D'), { D: 3000 })).toBe('d = D = 3000');
  });

  it('prints NaN when the expression failed, so the line is visibly wrong', () => {
    expect(printBasis('r', parsed('D/z'), { D: 3000, z: 0 })).toBe('r = D/z = 3000/0 = NaN');
  });

  it('rounds the result to 10 significant figures', () => {
    // π/4 · 3000² = 7 068 583.470577… → 7068583.471.
    expect(printBasis('A', parsed('PI/4*D^2'), { D: 3000 })).toBe('A = PI/4*D^2 = PI/4*3000^2 = 7068583.471');
  });
});

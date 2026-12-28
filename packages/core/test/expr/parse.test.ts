import { describe, expect, it } from 'vitest';
import { EXPR_MAX_DEPTH, parseExpression, printExpression } from '../../src/index';

// Parser for the fixed grammar of KERNEL §10 (ADR-0006, semantics in ADR-0011). Parse errors are
// diagnostics with a 0-based `start` offset into the source; the parser never throws.

function parseError(src: string, names?: readonly string[]) {
  const r = parseExpression(src, names ? { names } : undefined);
  expect(r.ok).toBe(false);
  if (r.ok) throw new Error('expected a parse error');
  expect(r.diagnostics).toHaveLength(1);
  return r.diagnostics[0]!;
}

describe('parseExpression: structure', () => {
  it('collects the free identifiers in first-use order, without PI', () => {
    const r = parseExpression('max(b, a) + PI*b - if(c > 0, d, a)');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.expr.identifiers).toEqual(['b', 'a', 'c', 'd']);
  });

  it('keeps the source and the normalised ASCII form', () => {
    const r = parseExpression(' D × 2 −  t ');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.expr.source).toBe(' D × 2 −  t ');
      expect(r.expr.normalized).toBe('D*2 - t');
    }
  });

  it('keeps explicit parentheses as group nodes', () => {
    const r = parseExpression('(a)');
    expect(r.ok && r.expr.ast).toEqual({ kind: 'group', inner: { kind: 'ident', name: 'a' } });
  });

  it('builds + - and * / chains flat (left to right), so long sums do not nest', () => {
    const r = parseExpression('a - b + c');
    expect(r.ok && r.expr.ast).toEqual({
      kind: 'sum',
      first: { kind: 'ident', name: 'a' },
      rest: [
        { op: '-', operand: { kind: 'ident', name: 'b' } },
        { op: '+', operand: { kind: 'ident', name: 'c' } },
      ],
    });
    const long = Array.from({ length: 500 }, (_, i) => `x${i}`).join(' + ');
    expect(parseExpression(long).ok).toBe(true);
  });

  it('binds unary minus tighter than ^, as the grammar (and spreadsheets) do', () => {
    // factor := unary ('^' unary)? → -2^2 is (-2)^2.
    const r = parseExpression('-2^2');
    expect(r.ok && r.expr.ast).toEqual({
      kind: 'pow',
      base: { kind: 'neg', operand: { kind: 'num', value: 2 } },
      exponent: { kind: 'num', value: 2 },
    });
  });

  it('parses if() with a comparison as its first argument', () => {
    const r = parseExpression('if(D >= 1000, 8, 4)');
    expect(r.ok && r.expr.ast).toEqual({
      kind: 'if',
      cond: { op: '>=', left: { kind: 'ident', name: 'D' }, right: { kind: 'num', value: 1000 } },
      then: { kind: 'num', value: 8 },
      else: { kind: 'num', value: 4 },
    });
  });

  it('accepts nesting up to the depth limit of 32 and refuses 33', () => {
    expect(EXPR_MAX_DEPTH).toBe(32);
    const nest = (n: number) => '('.repeat(n) + '1' + ')'.repeat(n);
    expect(parseExpression(nest(32)).ok).toBe(true);
    const d = parseError(nest(33));
    expect(d.code).toBe('expr.depth');
    // Unary minus and function calls count as nesting too.
    expect(parseExpression('-'.repeat(32) + '1').ok).toBe(true);
    expect(parseError('-'.repeat(33) + '1').code).toBe('expr.depth');
    expect(parseError('abs('.repeat(33) + '1' + ')'.repeat(33)).code).toBe('expr.depth');
  });

  it('survives hostile nesting without a stack overflow', () => {
    expect(parseError('('.repeat(100_000) + '1' + ')'.repeat(100_000)).code).toBe('expr.depth');
  });

  it('checks identifiers against declared names when given', () => {
    expect(parseExpression('D + t', { names: ['D', 't'] }).ok).toBe(true);
    const d = parseError('D + T', ['D', 't']);
    expect(d).toMatchObject({ code: 'expr.unknown-identifier', start: 4 });
    expect(d.message).toContain('T');
  });
});

describe('parseExpression: errors', () => {
  it.each([
    // [source, code, start offset, message fragment]
    ['', 'expr.empty', 0, 'empty'],
    ['   ', 'expr.empty', 0, 'empty'],
    ['1 +', 'expr.syntax', 3, 'expected a number'],
    ['(1 + 2', 'expr.syntax', 6, "missing ')'"],
    ['1 + 2)', 'expr.syntax', 5, "unexpected ')'"],
    ['2 3', 'expr.syntax', 2, 'expected an operator'],
    ['a b', 'expr.syntax', 2, 'expected an operator'],
    ['2(3)', 'expr.syntax', 1, 'expected an operator'],
    ['a ** 2', 'expr.syntax', 3, 'use ^'],
    ['* 2', 'expr.syntax', 0, 'expected a number'],
    ['+5', 'expr.syntax', 0, 'expected a number'],
    ['2^3^2', 'expr.syntax', 3, 'parentheses'],
    ['()', 'expr.syntax', 1, 'expected a number'],
    ['max(1,)', 'expr.syntax', 6, 'expected a number'],
    ['max(1 2)', 'expr.syntax', 6, 'expected'],
    ['sqrt()', 'expr.syntax', 5, 'expected a number'],
    ['a > b', 'expr.comparison-outside-if', 2, 'if('],
    ['max(a < b, 1)', 'expr.comparison-outside-if', 6, 'if('],
    ['if(a, 1, 2)', 'expr.if-needs-comparison', 4, 'comparison'],
    ['if(a > b > c, 1, 2)', 'expr.syntax', 9, 'chained'],
    ['if(a > b, 1)', 'expr.arity', 0, '3 arguments'],
    ['if(a > b, 1, 2, 3)', 'expr.arity', 0, '3 arguments'],
    ['if(a > b, c > d, 2)', 'expr.comparison-outside-if', 12, 'if('],
    ['sqrt(1, 2)', 'expr.arity', 0, '1 argument'],
    ['round(1, 2, 3)', 'expr.arity', 0, '1 or 2 arguments'],
    ['min(1)', 'expr.arity', 0, 'at least 2'],
    ['max(4)', 'expr.arity', 0, 'at least 2'],
    ['foo(1)', 'expr.unknown-function', 0, 'foo'],
    ['Sqrt(4)', 'expr.unknown-function', 0, 'sqrt'],
    ['D(2)', 'expr.unknown-function', 0, 'D'],
    ['sqrt + 1', 'expr.syntax', 0, 'function'],
    ['if + 1', 'expr.syntax', 0, 'function'],
    ['PI(2)', 'expr.unknown-function', 0, 'PI'],
    ['1 = 1', 'expr.syntax', 2, 'use =='],
  ])('%j → %s', (src, code, start, fragment) => {
    const d = parseError(src);
    expect(d).toMatchObject({ severity: 'error', code, start });
    expect(d.message).toContain(fragment);
  });

  it('names the column (1-based) in the message', () => {
    expect(parseError('1 + 2)').message).toContain('column 6');
  });

  it('round-trips: printing a parse and parsing the print give the same tree', () => {
    const sources = [
      'D_shell/2 + 50',
      'a - b + c*d/e',
      '-x^2 + 2^-y',
      '((a))',
      'a*-b',
      'a - -b',
      'if(D > 1000, max(a, b, c), min(1, 2))',
      'if(n == 4, 1, if(n != 3, 2, 3))',
      'sqrt(a^2 + b^2)',
      'round(PI*D/8)',
      'floor(x) + ceil(y) - abs(z)',
      '1e-7 + 1e+21 + 0.025',
      'PI/4*(OD^2 - ID^2)',
      '(a + b)^(1/3)',
      'if(a <= b, a, b) + if(a >= b, 1, 0) + if(a < b, 1, 0)',
    ];
    for (const src of sources) {
      const first = parseExpression(src);
      expect(first.ok, src).toBe(true);
      if (!first.ok) continue;
      const printed = printExpression(first.expr);
      const second = parseExpression(printed);
      expect(second.ok, printed).toBe(true);
      if (second.ok) {
        expect(second.expr.ast, src).toEqual(first.expr.ast);
        expect(printExpression(second.expr), src).toBe(printed);
      }
    }
  });
});

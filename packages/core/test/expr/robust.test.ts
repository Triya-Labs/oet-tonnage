import { describe, expect, it } from 'vitest';
import { evaluateExpression, parseExpression, printExpression } from '../../src/index';

// Robustness over generated inputs (fixed-seed LCG, so the run is reproducible): the parser and the
// evaluator never throw, a successful parse round-trips through the printer, and the evaluator's
// contract holds — the value is finite or NaN, never ±Infinity, and NaN exactly when diagnosed
// (or when an input is non-finite in an untaken branch, which this scope never has).

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ATOMS = ['a', 'b', 'zero', 'neg', 'PI', '0', '1', '2', '0.5', '1e308', '3', '10'];
const PIECES = [
  ...ATOMS,
  '+',
  '-',
  '*',
  '/',
  '^',
  '(',
  ')',
  ',',
  '>',
  '>=',
  '==',
  ' ',
  'sqrt(',
  'max(',
  'min(',
  'if(',
  'round(',
  'abs(',
];
const scope = { a: 7, b: -2.5, zero: 0, neg: -1 };

describe('expression robustness', () => {
  it('never throws on 5000 random token soups', () => {
    const rnd = lcg(20261201);
    let parsedCount = 0;
    for (let k = 0; k < 5000; k++) {
      const n = 1 + Math.floor(rnd() * 14);
      const src = Array.from({ length: n }, () => PIECES[Math.floor(rnd() * PIECES.length)]).join('');
      const p = parseExpression(src);
      if (!p.ok) {
        expect(p.diagnostics, src).toHaveLength(1);
        continue;
      }
      parsedCount++;
      const again = parseExpression(printExpression(p.expr));
      expect(again.ok && again.expr.ast, src).toEqual(p.expr.ast);
      const r = evaluateExpression(p.expr, scope);
      expect(Number.isFinite(r.value) || Number.isNaN(r.value), src).toBe(true);
      expect(Number.isNaN(r.value), src).toBe(r.diagnostics.length > 0);
    }
    // The soup should exercise the evaluator too, not only parse errors.
    expect(parsedCount).toBeGreaterThan(200);
  });

  it('never throws on random characters, including surrogate pairs', () => {
    const rnd = lcg(42);
    const chars = [
      'a',
      '1',
      '.',
      'e',
      '+',
      '(',
      ')',
      '×',
      '−',
      '÷',
      '=',
      '!',
      '<',
      '>',
      '😀',
      '\u0000',
      'Ø',
      ' ',
    ];
    for (let k = 0; k < 2000; k++) {
      const src = Array.from(
        { length: Math.floor(rnd() * 10) },
        () => chars[Math.floor(rnd() * chars.length)],
      ).join('');
      expect(() => evaluateExpression(src, scope), src).not.toThrow();
    }
  });
});

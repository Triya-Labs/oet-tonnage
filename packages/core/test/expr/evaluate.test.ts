import { describe, expect, it } from 'vitest';
import { evaluateExpression, parseExpression } from '../../src/index';

// Evaluator for KERNEL §10. Every expected value below is worked by hand in the comment beside it.
// Values are plain numbers in whatever unit the inputs carry (part inputs are mm, kg, count, deg).

const scope = {
  D: 3000, // shell ID, mm
  t: 12, // thickness, mm
  OD: 3024, // 3000 + 2·12
  ID: 3000,
  n: 4,
  h: 750,
  x: -3,
  half: 0.5,
  zero: 0,
  D_shell: 3000,
};

function value(src: string, s: Record<string, number> = scope): number {
  const r = evaluateExpression(src, s);
  expect(r.diagnostics, `${src}: ${r.diagnostics.map((d) => d.message).join('; ')}`).toEqual([]);
  return r.value;
}

describe('evaluateExpression: arithmetic', () => {
  it.each([
    // [source, expected, hand derivation]
    ['42', 42, 'literal'],
    ['1 + 2', 3, '1 + 2 = 3'],
    ['7 - 10', -3, '7 − 10 = −3'],
    ['6 * 7', 42, '6 × 7 = 42'],
    ['7 / 2', 3.5, '7 ÷ 2 = 3.5'],
    ['2 ^ 10', 1024, '2^10 = 1024'],
    ['1 + 2 * 3', 7, '2·3 = 6 first, + 1 = 7'],
    ['(1 + 2) * 3', 9, '3 · 3 = 9'],
    ['10 - 4 - 3', 3, 'left to right: (10 − 4) − 3 = 3, not 10 − (4 − 3) = 9'],
    ['100 / 10 / 5', 2, 'left to right: (100 ÷ 10) ÷ 5 = 2'],
    ['8 / 2 * 4', 16, 'left to right: (8 ÷ 2) × 4 = 16'],
    ['2 * 3 ^ 2', 18, '3² = 9 first, × 2 = 18'],
    ['(2 * 3) ^ 2', 36, '6² = 36'],
    ['-2 ^ 2', 4, 'unary binds tighter than ^ (KERNEL §10 factor := unary ^ unary): (−2)² = 4'],
    ['-(2 ^ 2)', -4, '−(4) = −4'],
    ['0 - 2 ^ 2', -4, '0 − 4 = −4'],
    ['2 ^ -1', 0.5, '2^−1 = 1/2'],
    ['2 ^ (1 / 2)', Math.SQRT2, '√2'],
    ['--5', 5, '−(−5) = 5'],
    ['3 - -2', 5, '3 − (−2) = 5'],
    ['4 * -2', -8, '4 × (−2) = −8'],
    ['1e3 / 4', 250, '1000 ÷ 4 = 250'],
    ['.5 + .25', 0.75, '0.5 + 0.25'],
    ['2.5E-2 * 400', 10, '0.025 × 400 = 10'],
    ['16 ^ 0.25', 2, '⁴√16 = 2'],
    ['0 ^ 0', 1, 'IEEE pow(0, 0) = 1'],
    ['(-8) ^ 3', -512, '(−8)³ = −512 (integer exponent of a negative base is fine)'],
    ['3 × 4 ÷ 2 − 1', 5, 'Unicode aliases: 3·4 = 12, ÷ 2 = 6, − 1 = 5'],
  ])('%j = %d (%s)', (src, expected) => {
    expect(value(src)).toBeCloseTo(expected, 12);
  });

  it('evaluates long sums exactly in order', () => {
    // Σ_{i=1}^{200} i = 200·201/2 = 20100.
    const src = Array.from({ length: 200 }, (_, i) => String(i + 1)).join(' + ');
    expect(value(src)).toBe(20100);
  });
});

describe('evaluateExpression: identifiers and PI', () => {
  it.each([
    ['D_shell/2 + 50', 1550, 'KERNEL §10 example: 3000/2 + 50 = 1500 + 50 = 1550'],
    ['D + 2*t', 3024, '3000 + 24 = 3024 (shell OD)'],
    ['PI', Math.PI, 'π'],
    ['PI/4*D^2', 7068583.470577035, 'π/4 · 3000² = 0.785398163… × 9 000 000 = 7 068 583.47 mm²'],
    [
      'PI/4*(OD^2 - ID^2)',
      113549.725,
      'π/4 · (3024² − 3000²) = π/4 · (9 144 576 − 9 000 000) = π/4 · 144 576 = 113 549.7 mm²',
    ],
    ['PI*(D + t)', 9462.477073, 'mean circumference π·3012 = 9462.477 mm'],
    ['D/4', 750, '2:1 ellipsoidal head depth D/4 = 750 mm'],
    ['h*n', 3000, '750 · 4'],
    ['x^2', 9, '(−3)² = 9'],
    ['-x', 3, '−(−3)'],
    ['half*D', 1500, '0.5 · 3000'],
    ['0.06*D', 180, 'torispherical knuckle default rk = 0.06·3000 = 180 mm'],
  ])('%j = %d (%s)', (src, expected) => {
    expect(value(src)).toBeCloseTo(expected, 3);
  });

  it('is case-sensitive: d is not D', () => {
    const r = evaluateExpression('d + 1', scope);
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics[0]).toMatchObject({ code: 'expr.unknown-identifier', severity: 'error' });
  });

  it('never reads inherited object properties as inputs', () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const r = evaluateExpression(`${name} + 1`, {});
      expect(Number.isNaN(r.value), name).toBe(true);
      expect(r.diagnostics[0]?.code, name).toBe('expr.unknown-identifier');
    }
  });

  it('reports every unknown identifier once, even in an untaken if() branch', () => {
    // a and b are both unknown; a is used twice. Unknown names are a typo, not a runtime condition,
    // so they are reported whether or not their branch is taken.
    const r = evaluateExpression('if(D > 0, a, b) + a', scope);
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['expr.unknown-identifier', 'expr.unknown-identifier']);
    expect(r.diagnostics.map((d) => d.message).join(' ')).toMatch(/'a'.*'b'/);
  });

  it('flags a non-finite input value on the branch that uses it', () => {
    const r = evaluateExpression('w * 2', { w: Number.NaN });
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics).toEqual([expect.objectContaining({ code: 'expr.non-finite-input' })]);
    const inf = evaluateExpression('w + 1', { w: Number.POSITIVE_INFINITY });
    expect(Number.isNaN(inf.value)).toBe(true);
    expect(inf.diagnostics[0]?.code).toBe('expr.non-finite-input');
    // Untaken branch: no diagnostic. D = 3000 > 0 → 1.
    expect(value('if(D > 0, 1, w)', { D: 3000, w: Number.NaN })).toBe(1);
  });
});

describe('evaluateExpression: functions', () => {
  it.each([
    ['sqrt(144)', 12, '12² = 144'],
    ['sqrt(3^2 + 4^2)', 5, '√(9 + 16) = √25 = 5'],
    ['sqrt(h^2 + ((D - 1500)/2)^2)', 1060.660172, 'cone slant: √(750² + 750²) = 750√2 = 1060.660'],
    ['sqrt(0)', 0, '√0'],
    ['abs(-7.5)', 7.5, '|−7.5|'],
    ['abs(x)', 3, '|−3|'],
    ['min(3, 1, 2)', 1, 'smallest of 3, 1, 2'],
    ['max(3, 1, 2)', 3, 'largest of 3, 1, 2'],
    ['max(8, 0.8*t)', 9.6, 'thickness floor: max(8, 9.6) = 9.6'],
    ['min(D, 2500) + max(-1, x)', 2499, 'min = 2500, max(−1, −3) = −1 → 2499'],
    ['floor(7.9)', 7, '⌊7.9⌋'],
    ['floor(-7.1)', -8, '⌊−7.1⌋ = −8 (towards −∞)'],
    ['ceil(7.1)', 8, '⌈7.1⌉'],
    ['ceil(-7.9)', -7, '⌈−7.9⌉ = −7 (towards +∞)'],
    ['ceil(9462.48 / 2500)', 4, 'plates round a course: 3.785 → 4'],
    ['round(2.4)', 2, 'nearest'],
    ['round(2.5)', 3, 'half away from zero'],
    ['round(-2.5)', -3, 'half away from zero (not JS Math.round, which gives −2)'],
    ['round(-2.4)', -2, 'nearest'],
    ['round(PI*D/8)', 1178, 'π·3000/8 = 1178.097 → 1178'],
    ['floor((h*n - 0) / 600) + 1', 6, 'tray count: floor(3000/600) + 1 = 5 + 1 = 6'],
  ])('%j = %d (%s)', (src, expected) => {
    expect(value(src)).toBeCloseTo(expected, 5);
  });
});

describe('evaluateExpression: if() and comparisons', () => {
  it.each([
    ['if(D > 1000, 8, 4)', 8, '3000 > 1000 → 8'],
    ['if(D < 1000, 8, 4)', 4, '3000 < 1000 false → 4'],
    ['if(D >= 3000, 1, 0)', 1, 'equal counts as >='],
    ['if(D <= 3000, 1, 0)', 1, 'equal counts as <='],
    ['if(D > 3000, 1, 0)', 0, 'equal is not >'],
    ['if(D < 3000, 1, 0)', 0, 'equal is not <'],
    ['if(n == 4, 10, 20)', 10, '4 == 4'],
    ['if(n != 4, 10, 20)', 20, '4 != 4 false'],
    [
      'if(D <= 1000, 4, if(D <= 2000, 8, if(D <= 3000, 12, 16)))',
      12,
      'KERNEL §4 chair count by OD class: 3000 ≤ 3000 → 12',
    ],
    ['if(0.1 + 0.2 == 0.3, 1, 0)', 1, '0.30000000000000004 vs 0.3: equal within 1e-9 relative'],
    ['if(0.1 + 0.2 > 0.3, 1, 0)', 0, 'within tolerance, so not greater'],
    ['if(0.1 + 0.2 <= 0.3, 1, 0)', 1, 'within tolerance, so <= holds'],
    ['if(1 == 1.000001, 1, 0)', 0, '1e-6 apart is a real difference'],
    ['if(1e-12 == 0, 1, 0)', 1, 'near zero the tolerance is absolute 1e-9'],
    ['2 * if(t > 10, t, 10) + 1', 25, 't = 12 > 10 → 12; 2·12 + 1 = 25'],
    ['if(D/2 + 50 > 1500, D/2 + 50, 1500)', 1550, '1550 > 1500 → 1550'],
  ])('%j = %d (%s)', (src, expected) => {
    expect(value(src)).toBeCloseTo(expected, 12);
  });

  it('evaluates only the taken branch, so a guarded division is clean', () => {
    // zero = 0 → takes the then-branch, 1/zero is never computed.
    expect(value('if(zero == 0, 0, 1/zero)')).toBe(0);
    // n = 4 → else-branch 1/4 = 0.25.
    expect(value('if(n == 0, 0, 1/n)')).toBe(0.25);
  });

  it('gives NaN when the condition itself is NaN, without a second diagnostic', () => {
    const r = evaluateExpression('if(1/zero > 0, 1, 2)', scope);
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['expr.division-by-zero']);
  });
});

describe('evaluateExpression: runtime errors become diagnostics + NaN', () => {
  it.each([
    ['1 / 0', 'expr.division-by-zero'],
    ['0 / 0', 'expr.division-by-zero'],
    ['D / zero', 'expr.division-by-zero'],
    ['D / (t - 12)', 'expr.division-by-zero'],
    ['0 ^ -1', 'expr.division-by-zero'],
    ['sqrt(-1)', 'expr.domain'],
    ['sqrt(x)', 'expr.domain'],
    ['(-8) ^ (1/3)', 'expr.domain'],
    ['x ^ half', 'expr.domain'],
    ['10 ^ 400', 'expr.overflow'],
    ['1e300 * 1e300', 'expr.overflow'],
    ['1e308 + 1e308', 'expr.overflow'],
    ['-1e308 - 1e308', 'expr.overflow'],
  ])('%j → %s', (src, code) => {
    const r = evaluateExpression(src, scope);
    expect(Number.isNaN(r.value), src).toBe(true);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({ severity: 'error', code });
  });

  it('names the offending sub-expression in the message', () => {
    const r = evaluateExpression('D + D / (t - 12)', scope);
    expect(r.diagnostics[0]?.message).toContain('D/(t - 12)');
  });

  it('propagates NaN without cascading diagnostics', () => {
    // One division by zero; everything downstream is NaN but not re-reported.
    const r = evaluateExpression('sqrt(1/zero) * 2 + max(1/zero, 3) ^ 2', scope);
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['expr.division-by-zero']);
  });

  it('keeps NaN from turning into a number through pow(NaN, 0)', () => {
    // Math.pow(NaN, 0) is 1 in JS; a failed base must stay a failure.
    const r = evaluateExpression('(1/zero) ^ 0', scope);
    expect(Number.isNaN(r.value)).toBe(true);
  });

  it('returns parse diagnostics with NaN for bad source, never throws', () => {
    const r = evaluateExpression('2 +', scope);
    expect(Number.isNaN(r.value)).toBe(true);
    expect(r.diagnostics[0]?.code).toBe('expr.syntax');
    expect(() => evaluateExpression('(((', scope)).not.toThrow();
  });
});

describe('evaluateExpression: purity and reuse', () => {
  it('evaluates a parsed expression against many scopes', () => {
    const p = parseExpression('PI/4*D^2*t');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    // π/4 · 1000² · 10 = 7 853 981.63 mm³; π/4 · 2000² · 10 = 31 415 926.5 mm³ (×4 for 2× D).
    expect(evaluateExpression(p.expr, { D: 1000, t: 10 }).value).toBeCloseTo(7853981.634, 3);
    expect(evaluateExpression(p.expr, { D: 2000, t: 10 }).value).toBeCloseTo(31415926.536, 3);
  });

  it('is deterministic: equal inputs give deep-equal results', () => {
    const a = evaluateExpression('if(D > 1000, sqrt(D)/zero, 1)', scope);
    const b = evaluateExpression('if(D > 1000, sqrt(D)/zero, 1)', scope);
    expect(a).toEqual(b);
  });

  it('does not mutate the scope', () => {
    const s = { D: 1000 };
    const frozen = Object.freeze({ ...s });
    expect(() => evaluateExpression('D*2', frozen)).not.toThrow();
    expect(frozen).toEqual(s);
  });

  it('returns 0, not -0, for a negated zero', () => {
    expect(Object.is(value('-0'), 0)).toBe(true);
    expect(Object.is(value('-zero * 5'), 0)).toBe(true);
  });
});

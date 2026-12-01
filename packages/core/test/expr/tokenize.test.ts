import { describe, expect, it } from 'vitest';
import { tokenize } from '../../src/index';

// Tokenizer for the KERNEL §10 expression language. Positions are 0-based UTF-16 offsets into the
// original source; Unicode ×, ÷ and − come out as the ASCII operators they alias.

function kinds(src: string): string[] {
  const r = tokenize(src);
  if (!r.ok) throw new Error(r.diagnostics[0]?.message);
  return r.tokens.map((t) =>
    t.type === 'num' ? `num:${t.value}` : t.type === 'ident' ? `id:${t.name}` : t.type,
  );
}

describe('tokenize', () => {
  it('splits numbers, identifiers and every operator', () => {
    expect(kinds('D_shell/2 + 50')).toEqual(['id:D_shell', '/', 'num:2', '+', 'num:50', 'eof']);
    expect(kinds('a*(b-c)^2,')).toEqual([
      'id:a',
      '*',
      '(',
      'id:b',
      '-',
      'id:c',
      ')',
      '^',
      'num:2',
      ',',
      'eof',
    ]);
    expect(kinds('a>b a>=b a<b a<=b a==b a!=b')).toEqual([
      ...['id:a', '>', 'id:b'],
      ...['id:a', '>=', 'id:b'],
      ...['id:a', '<', 'id:b'],
      ...['id:a', '<=', 'id:b'],
      ...['id:a', '==', 'id:b'],
      ...['id:a', '!=', 'id:b'],
      'eof',
    ]);
  });

  it('reads decimal and exponent forms', () => {
    // 1e3 = 1000; 2.5E-2 = 0.025; .5 = 0.5; 7. = 7; 1e+21 = 10^21 (what String(1e21) prints).
    expect(kinds('1e3 2.5E-2 .5 7. 1e+21 007')).toEqual([
      'num:1000',
      'num:0.025',
      'num:0.5',
      'num:7',
      'num:1e+21',
      'num:7',
      'eof',
    ]);
  });

  it('normalises the Unicode aliases × ÷ − to * / -', () => {
    expect(kinds('a × b ÷ c − d')).toEqual(['id:a', '*', 'id:b', '/', 'id:c', '-', 'id:d', 'eof']);
  });

  it('skips spaces, tabs, newlines and non-breaking spaces', () => {
    expect(kinds(' \t1\n+ 2 ')).toEqual(['num:1', '+', 'num:2', 'eof']);
  });

  it('records source offsets', () => {
    const r = tokenize('ab + 12');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.tokens.map((t) => [t.start, t.end])).toEqual([
        [0, 2],
        [3, 4],
        [5, 7],
        [7, 7],
      ]);
    }
  });

  it.each([
    ['Ø + 1', 'unexpected character', 0],
    ['a = b', 'use ==', 2],
    ['a ! b', 'unexpected character', 2],
    ['2x', 'malformed number', 0],
    ['1.2.3', 'malformed number', 0],
    ['2e', 'malformed number', 0],
    ['3 $', 'unexpected character', 2],
  ])('rejects %j', (src, message, start) => {
    const r = tokenize(src);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostics).toHaveLength(1);
      expect(r.diagnostics[0]).toMatchObject({ severity: 'error', code: 'expr.syntax', start });
      expect(r.diagnostics[0]?.message).toContain(message);
    }
  });

  it('rejects a literal too large for a double', () => {
    const r = tokenize('1e400');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostics[0]?.code).toBe('expr.overflow');
  });
});

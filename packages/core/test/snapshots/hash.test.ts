// Content hashing (docs/KERNEL.md §17.1): SHA-256 against FIPS 180-4 vectors and Node's implementation,
// canonical JSON (RFC 8785 style), contentHash, cloneJson.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson, cloneJson, contentHash, sha256Hex, utf8 } from '../../src/index';

const nodeSha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('sha256Hex', () => {
  it('matches the FIPS 180-2 Appendix B examples', () => {
    // B.1 one-block message "abc"; B.2 two-block 448-bit message.
    expect(sha256Hex(utf8('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('agrees with node:crypto across every padding boundary (0–200 bytes) and on 1 000 000 × "a"', () => {
    for (let n = 0; n <= 200; n++) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 31 + n * 7) & 0xff;
      expect(sha256Hex(b)).toBe(nodeSha(b));
    }
    const million = new Uint8Array(1_000_000).fill(0x61);
    expect(sha256Hex(million)).toBe(nodeSha(million));
  });

  it('hashes UTF-8, not UTF-16: "é" is the two bytes C3 A9', () => {
    expect(Array.from(utf8('é'))).toEqual([0xc3, 0xa9]);
    expect(sha256Hex(utf8('é ∅ 𝔸'))).toBe(nodeSha(Buffer.from('é ∅ 𝔸', 'utf8')));
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every depth and writes no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('sorts by UTF-16 code units (RFC 8785 §3.2.3): "B" < "a" < "é"', () => {
    expect(canonicalJson({ é: 1, a: 2, B: 3 })).toBe('{"B":3,"a":2,"é":1}');
  });

  it('writes numbers as ECMAScript does: shortest round trip, -0 as 0, exponents for large/small', () => {
    expect(canonicalJson([0.1 + 0.2, -0, 1e21, 1e-7, 4006, 12.947288723606935])).toBe(
      '[0.30000000000000004,0,1e+21,1e-7,4006,12.947288723606935]',
    );
  });

  it('treats non-JSON values as JSON.stringify does, so a value and its JSON round trip agree', () => {
    const v = { a: undefined, b: [undefined, NaN, Infinity], c: null, d: 'q"\n' };
    expect(canonicalJson(v)).toBe('{"b":[null,null,null],"c":null,"d":"q\\"\\n"}');
    expect(canonicalJson(JSON.parse(JSON.stringify(v)))).toBe(canonicalJson(v));
  });

  it('refuses cycles and bigints', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => canonicalJson(a)).toThrow(/cyclic/);
    expect(() => canonicalJson({ n: 1n })).toThrow(/bigint/);
  });

  it('allows the same object twice when it is not a cycle', () => {
    const shared = { x: 1 };
    expect(canonicalJson([shared, shared])).toBe('[{"x":1},{"x":1}]');
  });
});

describe('contentHash', () => {
  it('is "sha256-" + the hex SHA-256 of the canonical UTF-8 text', () => {
    // canonicalJson({ b: 2, a: 1 }) = '{"a":1,"b":2}'
    expect(contentHash({ b: 2, a: 1 })).toBe(`sha256-${nodeSha(Buffer.from('{"a":1,"b":2}', 'utf8'))}`);
  });

  it('does not depend on key order', () => {
    expect(contentHash({ a: [1, { x: 1, y: 2 }], b: 'x' })).toBe(
      contentHash({ b: 'x', a: [1, { y: 2, x: 1 }] }),
    );
  });
});

describe('cloneJson', () => {
  it('deep-copies objects and arrays and drops undefined members', () => {
    const src = { a: { b: [1, { c: 2 }] }, u: undefined };
    const copy = cloneJson(src);
    expect(copy).toEqual({ a: { b: [1, { c: 2 }] } });
    expect('u' in copy).toBe(false);
    (copy.a.b[1] as { c: number }).c = 9;
    expect((src.a.b[1] as { c: number }).c).toBe(2);
  });
});

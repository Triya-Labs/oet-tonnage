import { describe, expect, it } from 'vitest';
import { createIdFactory, isUuid, uuidV7, uuidV7Timestamp } from '../../src/index';

// UUID v7 layout (RFC 9562 §5.7): 48-bit big-endian unix_ts_ms | ver (4 bits = 0111) | rand_a (12)
// | var (2 bits = 10) | rand_b (62). We take 10 random bytes r[0..9]:
//   byte 6 = 0x70 | (r0 & 0x0f), byte 7 = r1, byte 8 = 0x80 | (r2 & 0x3f), bytes 9..15 = r3..r9.

describe('uuidV7', () => {
  it('reproduces the RFC 9562 Appendix A.6 example', () => {
    // Timestamp 2022-02-22T19:22:22.000Z = 1645557742000 ms.
    // Hex: 0x017F22E2 = 25109218; 25109218 × 65536 = 1645557710848; + 0x79B0 (31152) = 1645557742000.
    //   → bytes 0..5 = 01 7F 22 E2 79 B0.
    // Expected UUID 017F22E2-79B0-7CC3-98C4-DC0C0C07398F, so choose the random bytes that produce it:
    //   byte 6 = 0x7C → r0 & 0x0f = 0xC; byte 7 = 0xC3 = r1;
    //   byte 8 = 0x98 = 0x80 | 0x18 → r2 & 0x3f = 0x18; bytes 9..15 = C4 DC 0C 0C 07 39 8F = r3..r9.
    const random = new Uint8Array([0x0c, 0xc3, 0x18, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f]);
    expect(uuidV7(1645557742000, random)).toBe('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
  });

  it('forces version and variant bits whatever the random bytes are', () => {
    // ms = 0 → 000000000000. All-ones random: byte 6 = 0x70 | 0x0f = 0x7f; byte 8 = 0x80 | 0x3f = 0xbf.
    expect(uuidV7(0, new Uint8Array(10).fill(0xff))).toBe('00000000-0000-7fff-bfff-ffffffffffff');
    // All-zero random: byte 6 = 0x70, byte 8 = 0x80.
    expect(uuidV7(0, new Uint8Array(10))).toBe('00000000-0000-7000-8000-000000000000');
  });

  it('encodes the largest 48-bit timestamp', () => {
    // 2^48 − 1 = 281474976710655 = 0xFFFFFFFFFFFF.
    expect(uuidV7(281474976710655, new Uint8Array(10))).toBe('ffffffff-ffff-7000-8000-000000000000');
  });

  it('round-trips the timestamp', () => {
    const id = uuidV7(1645557742000, new Uint8Array(10).fill(0xab));
    expect(uuidV7Timestamp(id)).toBe(1645557742000);
  });

  it('sorts lexicographically in creation-time order', () => {
    const r = new Uint8Array(10).fill(0xff);
    const a = uuidV7(1_700_000_000_000, r);
    const b = uuidV7(1_700_000_000_001, new Uint8Array(10));
    expect(a < b).toBe(true);
  });

  it('rejects timestamps outside 0 … 2^48 − 1 and non-integers', () => {
    const r = new Uint8Array(10);
    expect(() => uuidV7(-1, r)).toThrow(RangeError);
    expect(() => uuidV7(281474976710656, r)).toThrow(RangeError);
    expect(() => uuidV7(1.5, r)).toThrow(RangeError);
    expect(() => uuidV7(Number.NaN, r)).toThrow(RangeError);
  });

  it('requires exactly 10 random bytes', () => {
    expect(() => uuidV7(0, new Uint8Array(9))).toThrow(RangeError);
    expect(() => uuidV7(0, new Uint8Array(16))).toThrow(RangeError);
  });
});

describe('isUuid', () => {
  it('accepts canonical lowercase RFC 9562 UUIDs of any version', () => {
    expect(isUuid('017f22e2-79b0-7cc3-98c4-dc0c0c07398f')).toBe(true); // v7
    expect(isUuid('f47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe(true); // v4
  });

  it('rejects uppercase, braces, wrong variant, nil and junk', () => {
    expect(isUuid('017F22E2-79B0-7CC3-98C4-DC0C0C07398F')).toBe(false);
    expect(isUuid('{017f22e2-79b0-7cc3-98c4-dc0c0c07398f}')).toBe(false);
    expect(isUuid('017f22e2-79b0-7cc3-c8c4-dc0c0c07398f')).toBe(false); // variant 110x
    expect(isUuid('00000000-0000-0000-0000-000000000000')).toBe(false);
    expect(isUuid('V-101')).toBe(false);
  });
});

describe('createIdFactory', () => {
  it('draws time and randomness from the injected source (the kernel never reads the clock)', () => {
    const calls: number[] = [];
    const next = createIdFactory({
      now: () => 1645557742000,
      randomBytes: (n) => {
        calls.push(n);
        return new Uint8Array([0x0c, 0xc3, 0x18, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f]);
      },
    });
    expect(next()).toBe('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
    expect(calls).toEqual([10]);
  });
});

// UUID v7 ids (ADR-0005, RFC 9562 §5.7). Pure: the caller supplies the clock and the random bytes, so
// the kernel stays deterministic (docs/KERNEL.md §12). The web app passes `Date.now` and
// `crypto.getRandomValues`; tests pass fixed values.

/** Largest unix-ms timestamp a UUID v7 can carry: 2^48 − 1. */
const MAX_UNIX_MS = 2 ** 48 - 1;

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

/**
 * Canonical UUID text: lowercase hex 8-4-4-4-12, version 1–8, RFC 9562 variant (10xx). The nil and
 * max UUIDs and other variants are rejected. Any version is accepted on read; the app writes v7.
 */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** True when `value` is a canonical lowercase RFC 9562 UUID (see {@link UUID_PATTERN}). */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Builds a UUID v7 from a unix timestamp and 10 random bytes (RFC 9562 §5.7). Layout: 48-bit
 * big-endian ms | version 7 | 12 bits of `random[0..1]` | variant 10 | 62 bits of `random[2..9]`.
 *
 * @param unixMs integer milliseconds since 1970-01-01T00:00:00Z, 0 … 2^48 − 1
 * @param random exactly 10 bytes; the version and variant bits overwrite 6 of the 80 bits
 * @throws RangeError for a timestamp out of range or the wrong number of random bytes (caller bugs,
 *   not user data)
 */
export function uuidV7(unixMs: number, random: Uint8Array): string {
  if (!Number.isInteger(unixMs) || unixMs < 0 || unixMs > MAX_UNIX_MS) {
    throw new RangeError(`uuidV7: timestamp must be an integer 0 … 2^48 − 1 ms, got ${unixMs}`);
  }
  if (random.length !== 10) {
    throw new RangeError(`uuidV7: needs exactly 10 random bytes, got ${random.length}`);
  }
  const b = new Uint8Array(16);
  // 48-bit timestamp, big-endian. Bitwise operators are 32-bit, so peel bytes off by division.
  let ms = unixMs;
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = 0x70 | (random[0]! & 0x0f);
  b[7] = random[1]!;
  b[8] = 0x80 | (random[2]! & 0x3f);
  b.set(random.subarray(3), 9);
  const h = Array.from(b, (x) => HEX[x]!);
  return (
    h.slice(0, 4).join('') +
    '-' +
    h.slice(4, 6).join('') +
    '-' +
    h.slice(6, 8).join('') +
    '-' +
    h.slice(8, 10).join('') +
    '-' +
    h.slice(10).join('')
  );
}

/** The unix-ms timestamp in the first 48 bits of a UUID v7 (no version check). */
export function uuidV7Timestamp(id: string): number {
  return Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

/** Clock and randomness supplied by the host (browser, CLI or test). */
export interface IdSource {
  /** Unix time in ms. */
  now: () => number;
  /** `n` cryptographically random bytes. */
  randomBytes: (n: number) => Uint8Array;
}

/** Returns a function that mints a new UUID v7 from `source` on each call. */
export function createIdFactory(source: IdSource): () => string {
  return () => uuidV7(source.now(), source.randomBytes(10));
}

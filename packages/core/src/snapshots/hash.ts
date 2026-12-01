// Content hashing for snapshots and packages (docs/KERNEL.md §17.1, DATA-MODEL §7, ADR-0019): canonical JSON
// (RFC 8785 style) and a dependency-free SHA-256 (FIPS 180-4). Pure and synchronous, so the kernel can hash in
// Node, a worker or the browser without WebCrypto (whose digest is async and a global).
import { strToU8 } from 'fflate';

/** SHA-256 round constants: first 32 bits of the fractional parts of the cube roots of the first 64 primes. */
const K = new Uint32Array(64);
/** Initial hash: first 32 bits of the fractional parts of the square roots of the first 8 primes. */
const H0 = new Uint32Array(8);
{
  // Computed, not typed in: FIPS 180-4 §4.2.2 and §5.3.3 define the constants this way.
  const primes: number[] = [];
  for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p !== 0)) primes.push(n);
  const frac32 = (x: number): number => {
    // 2^32 · frac(x) without losing the low bits: split x into integer part and the rest.
    const f = x - Math.floor(x);
    return Math.floor(f * 0x100000000) >>> 0;
  };
  primes.forEach((p, i) => {
    K[i] = frac32(exactRoot(p, 3));
    if (i < 8) H0[i] = frac32(exactRoot(p, 2));
  });
}

/**
 * The real `k`-th root of a small integer `n`, correct to the 2⁻³² digit the constants need: a double carries
 * 53 bits and n ≤ 311 needs at most 9 integer bits, so 44 fraction bits survive; one Newton step on the rounded
 * root removes the last-ulp error of `Math.cbrt`/`Math.sqrt`.
 */
function exactRoot(n: number, k: 2 | 3): number {
  const r = k === 2 ? Math.sqrt(n) : Math.cbrt(n);
  return k === 2 ? r - (r * r - n) / (2 * r) : r - (r * r * r - n) / (3 * r * r);
}

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 of `data` as 64 lowercase hex digits (FIPS 180-4). Pure; never throws. */
export function sha256Hex(data: Uint8Array): string {
  const h = H0.slice();
  const bitLen = data.length * 8;
  // Message + 0x80 + zero padding + 64-bit big-endian length, to a multiple of 64 bytes.
  const total = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(total - 4, bitLen >>> 0);

  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(off + t * 4);
    for (let t = 16; t < 64; t++) {
      const w15 = w[t - 15]!;
      const w2 = w[t - 2]!;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) >>> 0;
    }
    let a = h[0]!;
    let b = h[1]!;
    let c = h[2]!;
    let d = h[3]!;
    let e = h[4]!;
    let f = h[5]!;
    let g = h[6]!;
    let hh = h[7]!;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[t]! + w[t]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  let out = '';
  for (const x of h) out += x.toString(16).padStart(8, '0');
  return out;
}

/**
 * Canonical JSON (KERNEL §17.1; RFC 8785 style): object keys sorted by UTF-16 code units, no whitespace,
 * numbers and strings as `JSON.stringify` writes them (ECMAScript shortest round-trip numbers, `-0` → `0`).
 * Values JSON cannot hold behave as `JSON.stringify` treats them, so a value and its JSON round trip give the
 * same text: `undefined`, functions and symbols are dropped from objects and become `null` in arrays;
 * non-finite numbers become `null`. Objects with `toJSON` (dates) use it. Throws only on a cycle or a bigint,
 * which no kernel document contains.
 */
export function canonicalJson(value: unknown): string {
  const seen = new Set<object>();
  const write = (v: unknown, inArray: boolean): string | undefined => {
    if (v !== null && typeof v === 'object' && typeof (v as { toJSON?: unknown }).toJSON === 'function') {
      v = (v as { toJSON: () => unknown }).toJSON();
    }
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol')
      return inArray ? 'null' : undefined;
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'bigint') throw new TypeError('canonicalJson: bigint is not JSON');
      return JSON.stringify(v);
    }
    if (seen.has(v)) throw new TypeError('canonicalJson: cyclic structure');
    seen.add(v);
    let s: string;
    if (Array.isArray(v)) {
      s = `[${v.map((x) => write(x, true)).join(',')}]`;
    } else {
      const parts: string[] = [];
      for (const k of Object.keys(v).sort()) {
        const x = write((v as Record<string, unknown>)[k], false);
        if (x !== undefined) parts.push(`${JSON.stringify(k)}:${x}`);
      }
      s = `{${parts.join(',')}}`;
    }
    seen.delete(v);
    return s;
  };
  return write(value, false) ?? 'null';
}

/** UTF-8 bytes of a string. */
export function utf8(text: string): Uint8Array {
  return strToU8(text);
}

/** `"sha256-" + sha256Hex(utf8(canonicalJson(value)))` — the content hash format of DATA-MODEL §7. */
export function contentHash(value: unknown): string {
  return `sha256-${sha256Hex(utf8(canonicalJson(value)))}`;
}

/**
 * A deep copy of a JSON document (plain objects, arrays, primitives). `undefined` members are dropped like JSON
 * does; other values are copied by reference. The kernel has no `structuredClone` (no DOM or Node globals).
 */
export function cloneJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => cloneJson(v)) as T;
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = cloneJson(v);
    return out as T;
  }
  return value;
}

// Nominal pipe sizes as engineers write them (PRD §8.4, ADR-0118): NPS in inches (`6"`, `1-1/2`) or DN / NB in
// millimetres (`150 NB`, `DN 50`). The model stores the NPS label as a number (DATA-MODEL §4); this reads text into it.
import type { ParseResult } from '../components/table';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';

/**
 * DN of the NPS sizes below 4. From NPS 4 up, DN = 25 × NPS. Extracted by script from the size tables of Wikipedia
 * "Nominal Pipe Size" (ASME B36.10M, ISO 6708) and agreeing with the Engineering ToolBox NPS/DN table; the test
 * holds the whole list.
 */
const SMALL_DN: readonly (readonly [dn: number, nps: number])[] = [
  [6, 0.125],
  [8, 0.25],
  [10, 0.375],
  [15, 0.5],
  [20, 0.75],
  [25, 1],
  [32, 1.25],
  [40, 1.5],
  [50, 2],
  [65, 2.5],
  [80, 3],
  [90, 3.5],
];
/** Largest size the pipe and flange tables may hold. */
const MAX_NPS = 60;

/** NPS of a DN (= NB) size, or `undefined` when there is no such size. */
export function npsOfDn(dn: number): number | undefined {
  const small = SMALL_DN.find(([d]) => d === dn);
  if (small) return small[1];
  const nps = dn / 25;
  return nps >= 4 && nps <= MAX_NPS && isNps(nps) ? nps : undefined;
}

/** Whether a number is a size of the NPS series (`25` is not, so it can only be DN 25). */
const isNps = (v: number) => v < 4 || v === 5 || (v % 2 === 0 && v <= MAX_NPS);

/** `6`, `0.75`, `2,5`, `3/4`, `1-1/2`, `1 1/2` → a positive number. */
function sizeNumber(s: string): number | undefined {
  const mixed = /^(\d+)[\s-]+(\d+)\/(\d+)$/.exec(s);
  if (mixed) {
    const den = Number(mixed[3]);
    return den > 0 ? Number(mixed[1]) + Number(mixed[2]) / den : undefined;
  }
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 && Number(frac[1]) > 0 ? Number(frac[1]) / den : undefined;
  }
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return undefined;
  const v = Number(s.replace(',', '.'));
  return v > 0 ? v : undefined;
}

const DN_MARK = /\b(?:dn|nb|nd|mm)\b/i;
const INCH_MARK = /["”″]|''|’’|\bin(?:ch(?:es)?)?\b\.?|\bnps\b/i;
/** Puts a space between a mark and a digit it touches, so `DN150`, `150NB` and `6in` split into words. */
const spaced = (s: string) => s.replace(/(\d)(?=[a-z])/gi, '$1 ').replace(/([a-z])(?=\d)/gi, '$1 ');

/**
 * Pipe size in text → NPS, or `undefined` when it is not a size. An inch mark (`6"`, `6 in`, `NPS 6`) means NPS, a DN
 * mark (`DN 150`, `150 NB`, `150 mm`) means DN. A bare number is NPS, unless `bareIsDn` (the column says so) or there
 * is no such NPS (150 → DN 150, 25 → DN 25). A second size in brackets is ignored: `6" (150 NB)`.
 */
export function parseNps(text: string, options: { bareIsDn?: boolean } = {}): number | undefined {
  const s = spaced(text.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')).trim();
  const bare = s.replace(new RegExp(INCH_MARK, 'gi'), ' ').replace(new RegExp(DN_MARK, 'gi'), ' ').trim();
  const v = sizeNumber(bare);
  if (v === undefined) return undefined;
  if (INCH_MARK.test(s)) return v;
  if (DN_MARK.test(s) || options.bareIsDn || !isNps(v)) return npsOfDn(v);
  return v;
}

/** Whether a pasted column of sizes is in DN: its header says so, or some bare number in it exists only as a DN. */
export function columnIsDn(texts: readonly string[], header: string | undefined): boolean {
  const h = spaced(header ?? '');
  if (/\b(?:nps|inch(?:es)?|in)\b|["”″]/i.test(h)) return false;
  if (DN_MARK.test(h)) return true;
  return texts.some((x) => {
    const v = sizeNumber(x.trim());
    return (
      (v !== undefined && !isNps(v) && npsOfDn(v) !== undefined) ||
      (DN_MARK.test(spaced(x)) && !INCH_MARK.test(x))
    );
  });
}

/** The `parse` of a size column; `bareIsDn` as in `parseNps`. Empty → null. */
export const npsCell =
  (options: { bareIsDn?: boolean } = {}) =>
  (text: string): ParseResult => {
    if (text.trim() === '') return { ok: true, value: null };
    const v = parseNps(text, options);
    return v === undefined
      ? { ok: false, message: tf('nozzles.error.nps', { text: text.trim() }) }
      : { ok: true, value: v };
  };

/** The `readPasted` of a size column. */
export const npsPaste = (texts: readonly string[], header: string | undefined) =>
  npsCell({ bareIsDn: columnIsDn(texts, header) });

/** Pressure class: `150`, `#150`, `150#`, `CL 300`, `Class 300`, `300 LB`, `300 RF`. Empty → null. */
export function classCell(text: string): ParseResult {
  if (text.trim() === '') return { ok: true, value: null };
  const m = /^\s*(?:ansi|asme)?\s*(?:class|cl\.?|#)?\s*(\d+)\s*(?:#|lbs?\.?)?\s*(?:rf|ff|rtj)?\s*$/i.exec(
    text,
  );
  return m && Number(m[1]) > 0
    ? { ok: true, value: Number(m[1]) }
    : { ok: false, message: tf('nozzles.error.cls', { text: text.trim() }) };
}

export const sizeMissing = () => t('nozzles.error.sizeMissing');

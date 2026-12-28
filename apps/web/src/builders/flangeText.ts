// Flange type, facing and blind as a nozzle schedule writes them in one word: `WNRF`, `SO/RF`, `LWN RTJ`,
// `WNRF + BLRF` (ADR-0141). Anything that is not known is refused, never guessed: `SWRF` is no slip-on.
import type { NozzleRow } from '@oet/tonnage-core';

export interface FlangeText {
  type?: NozzleRow['flangeType'];
  facing?: NonNullable<NozzleRow['facing']>;
  blind?: boolean;
}

const PHRASES: readonly [RegExp, string][] = [
  [/\bLONG[\s-]*WELD(ING)?[\s-]*NECK\b/g, ' LWN '],
  [/\bWELD(ING)?[\s-]*NECK(ED)?\b/g, ' WN '],
  [/\bSLIP[\s-]*ON\b/g, ' SO '],
  [/\bLAP(PED)?[\s-]*JOINT\b/g, ' LJ '],
  [/\bRAISED[\s-]*FACE\b/g, ' RF '],
  [/\b(FLAT|FULL)[\s-]*FACE\b/g, ' FF '],
  [/\bRING[\s-]*(TYPE[\s-]*)?JOINT\b/g, ' RTJ '],
  [/\bBLIND(ED)?\b/g, ' BL '],
  [/\b(NO FLANGE|BUTT[\s-]*WELD(ED)?|PLAIN( END)?|BEVEL(L?ED)?( END)?)\b/g, ' NONE '],
  [/\bWN-B\b/g, ' WN SERB '],
  [/\bSER(IES)?[\s.-]*B\b/g, ' SERB '],
  [/\bSER(IES)?[\s.-]*A\b/g, ' '],
  // Standards, roughness and joining words say nothing about the type.
  [/\bB[\s.]*16[\s.]*(5|47)\b/g, ' '],
  [/\b\d+(-\d+)?\s*(AARH|RMS)\b/g, ' '],
  [/\b(ANSI|ASME|FLGD?|FLANGED?|FACING|TYPE|WITH|AND|C\/W|W\/)(?![A-Z])/g, ' '],
];
const WORD = /^(LWN|WN|SO|LJ|RTJ|RJ|RF|FF|SF|BLD|BL|BF|SERB|NONE|BW)/;

/** Reads a flange word; `{}` for an empty text, `undefined` when a part of it is not known. */
export function readFlangeText(text: string): FlangeText | undefined {
  let s = text.toUpperCase();
  for (const [from, to] of PHRASES) s = s.replace(from, to);
  const out: FlangeText = {};
  let seriesB = false;
  for (const token of s.split(/[^A-Z0-9]+/).filter(Boolean)) {
    let rest = token;
    while (rest !== '') {
      const word = WORD.exec(rest)?.[1];
      if (!word) return undefined;
      rest = rest.slice(word.length);
      if (word === 'LWN' || word === 'WN' || word === 'SO' || word === 'LJ') {
        if (out.type !== undefined && out.type !== word) return undefined;
        out.type = word;
      } else if (word === 'NONE' || word === 'BW') out.type = 'none';
      else if (word === 'RTJ' || word === 'RJ') out.facing = 'RTJ';
      else if (word === 'RF' || word === 'FF') out.facing = word;
      else if (word.startsWith('B')) out.blind = true;
      else if (word === 'SERB') seriesB = true;
    }
  }
  if (seriesB && (out.type === undefined || out.type === 'WN')) out.type = 'WN-B';
  return out;
}

const CLASS = /^\s*(?:ansi|asme)?\s*(?:class|cl\.?|#)?\s*(\d+)\s*(?:#|lbs?\b\.?)?/i;

/** `150# WNRF`, `CL 300 RTJ`, `600`: the pressure class and what stands after it; `undefined` when not understood. */
export function readRating(text: string): { cls: number; flange: FlangeText } | undefined {
  const m = CLASS.exec(text);
  const cls = Number(m?.[1]);
  if (!m || !(cls > 0)) return undefined;
  const flange = readFlangeText(text.slice(m[0].length));
  return flange && { cls, flange };
}

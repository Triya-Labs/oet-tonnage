// @vitest-environment node
/// <reference types="node" />
// Node environment: Vitest's CSS handling would blank a `?raw` import of tokens.css, so the file is read from disk.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// WCAG 2.x AA over every text/background pair of every filled token set in `tokens.css` (ADR-0100, ADR-0101).
// The eight sets are Drafting, Instrument, Workshop and Professional (ADR-0113), each light and dark. Drafting is filled by M8 R1 and Workshop by
// M8 10; Instrument is an empty block until M8 9b. A block with any declaration is required to be complete and pass; an
// empty block is listed as a todo, so 9b and 10 need no edit here: filling a block is what turns its checks on.

type Style = 'drafting' | 'instrument' | 'workshop' | 'professional';
const SETS: { style: Style; theme: 'light' | 'dark'; selector: string }[] = [
  { style: 'drafting', theme: 'light', selector: ":root[data-style='drafting'][data-theme='light']" },
  { style: 'drafting', theme: 'dark', selector: ":root[data-style='drafting'][data-theme='dark']" },
  { style: 'instrument', theme: 'light', selector: ":root[data-style='instrument'][data-theme='light']" },
  { style: 'instrument', theme: 'dark', selector: ":root[data-style='instrument'][data-theme='dark']" },
  { style: 'workshop', theme: 'light', selector: ":root[data-style='workshop'][data-theme='light']" },
  { style: 'workshop', theme: 'dark', selector: ":root[data-style='workshop'][data-theme='dark']" },
  { style: 'professional', theme: 'light', selector: ":root[data-style='professional'][data-theme='light']" },
  { style: 'professional', theme: 'dark', selector: ":root[data-style='professional'][data-theme='dark']" },
];
const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

/** The declarations of the block whose selector list contains `selector`. */
function block(selector: string): Record<string, string> | undefined {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]!
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((sel) => sel.trim());
    if (!selectors.includes(selector)) continue;
    const out: Record<string, string> = {};
    for (const d of m[2]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[d[1]!] = d[2]!.trim();
    return out;
  }
  return undefined;
}

function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground, background, minimum ratio]: 4.5 for text, 3 for large or graphical text.
const PAIRS: [string, string, number][] = [];
for (const fg of ['--text', '--text-muted', '--text-faint']) {
  for (const bg of ['--bg', '--surface', '--surface-sunken', '--surface-hover', '--accent-soft'])
    PAIRS.push([fg, bg, 4.5]);
}
for (const fg of ['--accent', '--accent-strong']) {
  for (const bg of ['--bg', '--surface', '--surface-sunken', '--accent-soft']) PAIRS.push([fg, bg, 4.5]);
}
PAIRS.push(['--on-accent', '--accent', 4.5]);
for (const fg of ['--warning', '--error', '--success']) {
  for (const bg of ['--bg', '--surface', '--surface-sunken']) PAIRS.push([fg, bg, 4.5]);
}
for (const fg of [
  '--maturity-datasheet',
  '--maturity-preliminary',
  '--maturity-detailed',
  '--maturity-vendor',
]) {
  for (const bg of ['--bg', '--surface', '--surface-sunken']) PAIRS.push([fg, bg, 4.5]);
}
// Outlines and rules that carry meaning (table frame, focus ring) need 3:1 against the sheet; hairlines do not.
// The ring also lands on sunken (dialog foot, table head) and hovered grounds, and a rule or input border that
// identifies a control (`--text-faint`) needs the same 3:1 (WCAG 1.4.11).
for (const bg of ['--surface', '--bg', '--surface-sunken', '--surface-hover', '--accent-soft'])
  PAIRS.push(['--focus-ring', bg, 3]);

// A set may also define a dark display for the live panel (Instrument panel, ADR-0100): `--display-*` text on its
// grounds. Sets without `--display-bg` skip these.
const DISPLAY_PAIRS: [string, string, number][] = [];
for (const fg of [
  '--display-text',
  '--display-muted',
  '--display-accent',
  '--display-warning',
  '--display-error',
]) {
  for (const bg of ['--display-bg', '--display-well', '--display-hover']) DISPLAY_PAIRS.push([fg, bg, 4.5]);
}
DISPLAY_PAIRS.push(
  ['--display-text', '--display-accent-soft', 4.5],
  ['--display-accent', '--display-accent-soft', 4.5],
);

// Professional (ADR-0113) is the accessibility skin: body and secondary text reach AAA (7:1) on every ground, the
// faint text (units, captions) 6:1, and a control's outline (`--border-strong`) 3:1 against the sheet and page. Its
// blue top bar re-maps text to `--bar-*` (style-professional.css); those pairs are AA on the bar and its states.
const PROFESSIONAL_PAIRS: [string, string, number][] = [];
for (const bg of ['--bg', '--surface', '--surface-sunken', '--surface-hover', '--accent-soft', '--zebra']) {
  PROFESSIONAL_PAIRS.push(['--text', bg, 7], ['--text-muted', bg, 7], ['--text-faint', bg, 6]);
}
PROFESSIONAL_PAIRS.push(['--border-strong', '--surface', 3], ['--border-strong', '--bg', 3]);
for (const fg of ['--bar-text', '--bar-muted', '--bar-warning', '--bar-error', '--bar-success']) {
  for (const bg of ['--bar-bg', '--bar-hover', '--bar-sunken']) PROFESSIONAL_PAIRS.push([fg, bg, 4.5]);
}
PROFESSIONAL_PAIRS.push(['--bar-text', '--bar-bg', 7], ['--bar-bg', '--bar-text', 4.5]);

describe('tokens.css contrast (WCAG AA)', () => {
  it('measures a known pair correctly', () => {
    // Black on white is exactly 21:1; #767676 on white is the classic 4.54:1 boundary.
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(SETS)('has a block for $style $theme', ({ selector }) => {
    expect(block(selector)).toBeDefined();
  });

  for (const set of SETS) {
    const key = `${set.style}-${set.theme}`;
    describe(key, () => {
      const decl = block(set.selector) ?? {};
      if (Object.keys(decl).length === 0) {
        it.todo(`${key}: token set not filled yet (M8 9b / 10); contrast is required once it is`);
        return;
      }
      if (set.style === 'professional') {
        it.each(PROFESSIONAL_PAIRS)('professional %s on %s ≥ %s:1', (fg, bg, min) => {
          expect(decl[fg], `${fg} defined`).toBeDefined();
          expect(decl[bg], `${bg} defined`).toBeDefined();
          const ratio = contrast(decl[fg]!, decl[bg]!);
          expect(
            ratio,
            `${fg} ${decl[fg]} on ${bg} ${decl[bg]} = ${ratio.toFixed(2)}`,
          ).toBeGreaterThanOrEqual(min);
        });
      }
      if (decl['--display-bg'] !== undefined) {
        it.each(DISPLAY_PAIRS)('display %s on %s ≥ %s:1', (fg, bg, min) => {
          const ratio = contrast(decl[fg]!, decl[bg]!);
          expect(
            ratio,
            `${fg} ${decl[fg]} on ${bg} ${decl[bg]} = ${ratio.toFixed(2)}`,
          ).toBeGreaterThanOrEqual(min);
        });
      }
      it.each(PAIRS)('%s on %s ≥ %s:1', (fg, bg, min) => {
        expect(decl[fg], `${fg} defined`).toBeDefined();
        expect(decl[bg], `${bg} defined`).toBeDefined();
        const ratio = contrast(decl[fg]!, decl[bg]!);
        expect(ratio, `${fg} ${decl[fg]} on ${bg} ${decl[bg]} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
          min,
        );
      });
    });
  }
});

// The Drafting sheet palette for reports (ADR-0100, ADR-0102). Reports are deliverables that others read and file,
// so they always use this palette, whatever style and theme the app is showing: nothing here reads `tokens.css`,
// `data-style` or `data-theme`. Values are the light Drafting set of UI-DESIGN §3 (paper printed white).
export type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Hex colours (`#rrggbb`) of the Drafting sheet, light. */
export const DRAFTING_HEX = {
  /** `--text`: ink. Text, schedule head rules, frame lines. */
  ink: '#121a26',
  /** `--text-muted`: secondary text. */
  muted: '#3e4957',
  /** `--text-faint`: labels, units, captions. */
  faint: '#5b6573',
  /** `--border`: hairlines between rows. */
  rule: '#d3d7cf',
  /** `--border-strong`: dividers inside a frame. */
  ruleStrong: '#9aa196',
  /** `--grid`: sketch grid. */
  grid: '#e7eae3',
  /** `--surface-sunken`: table heads. */
  sunken: '#f6f7f3',
  /** `--accent`: used for sheet numbers only (nothing in a report is live). */
  accent: '#1b4fd8',
} as const;

export type DraftingColour = keyof typeof DRAFTING_HEX;

export const DRAFTING: Readonly<Record<DraftingColour, Rgb>> = Object.fromEntries(
  Object.entries(DRAFTING_HEX).map(([k, v]) => [k, rgb(v)]),
) as Record<DraftingColour, Rgb>;

/** ARGB for SpreadsheetML (`FF` + hex without the `#`, upper case). */
export function argb(colour: DraftingColour): string {
  return `FF${DRAFTING_HEX[colour].slice(1).toUpperCase()}`;
}

/** Line weights in mm (UI-DESIGN §3: 2 px schedule rule, 1.5 px frame, 1 px head rule, hairline). */
export const LINE = { schedule: 0.5, frame: 0.4, head: 0.25, hair: 0.1 } as const;

/** Font family names: the workbook names them (Excel substitutes where Plex is not installed); the PDF embeds them. */
export const FONT_SANS = 'IBM Plex Sans';
export const FONT_MONO = 'IBM Plex Mono';

// Minimal SpreadsheetML (XLSX) writer (ADR-0004, ADR-0102): inline strings, numbers with a fixed number of decimals,
// the Drafting sheet cell styles (ruled table heads, title-block cells, Plex Mono numbers), column widths and a
// frozen header. Zipped deterministically by the kernel's
// `writeZip` (fixed timestamps, sorted entries), so the same workbook gives the same bytes on every machine.
import { writeZip } from '@oet/tonnage-core';
import { argb, FONT_MONO, FONT_SANS } from '../theme';

/**
 * Cell style: plain, bold (subtotals), title (sheet heading), head (table head: capitals on the sunken fill, ink
 * rules above and below), headRight (the same, right-aligned over numbers), label and tag/block (the cells of the
 * title block: a small capital label over its value; `tag` is the large mono tag), own (a value of the user's own in the
 * data book: bold in the accent colour).
 */
export type CellStyle = 'plain' | 'bold' | 'title' | 'head' | 'headRight' | 'label' | 'tag' | 'block' | 'own';

/** A number cell keeps its value and prints with `decimals` (0–4) and thousands grouping, or as it is (`general`). */
export interface NumberCell {
  v: number;
  decimals?: number | 'general';
  style?: CellStyle;
}
export interface TextCell {
  v: string;
  style?: CellStyle;
}
export type Cell = string | number | null | undefined | NumberCell | TextCell;

export interface Sheet {
  /** Sheet name; made valid and unique by `writeXlsx` (31 characters, no `[]:*?/\`). */
  name: string;
  rows: Cell[][];
  /** Rows frozen at the top (the header). */
  freezeRows?: number;
  /** Column widths in characters; missing columns are sized from their content (6–80). */
  widths?: number[];
  /** Columns (from 0) kept as text, also in cells typed later: Excel reads `1-1/2` as a date otherwise. */
  textColumns?: readonly number[];
}

export interface WorkbookMeta {
  title?: string;
  /** ISO date-time written as the created/modified date (fixed so output is deterministic). */
  date?: string;
  creator?: string;
}

const MAX_DECIMALS = 4;
// Style index layout in cellXfs: 0 plain text, 1 bold text, 2 title; then numbers per style × decimals:
// 3 + style·(MAX_DECIMALS + 1) + decimals with style 0 plain, 1 bold; then the text styles below.
const NUMBER_BASE = 3;
const TEXT_STYLES: readonly CellStyle[] = ['head', 'headRight', 'label', 'tag', 'block'];
const TEXT_BASE = NUMBER_BASE + 2 * (MAX_DECIMALS + 1);
// Then the cells of a data book sheet: number as it is, own number, text kept as text, own text.
const GENERAL = TEXT_BASE + TEXT_STYLES.length;
const GENERAL_OWN = GENERAL + 1;
const KEPT_TEXT = GENERAL + 2;
const OWN_TEXT = GENERAL + 3;

function numFmtId(decimals: number): number {
  // Built-in 3 = "#,##0", 4 = "#,##0.00"; others are custom from 164.
  if (decimals === 0) return 3;
  if (decimals === 2) return 4;
  return 164 + decimals;
}

function font(name: string, size: number, colour: Parameters<typeof argb>[0], bold = false): string {
  return `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="${argb(colour)}"/><name val="${name}"/><family val="2"/></font>`;
}

function border(sides: Partial<Record<'left' | 'right' | 'top' | 'bottom', 'thin' | 'medium'>>): string {
  const side = (n: 'left' | 'right' | 'top' | 'bottom'): string =>
    sides[n] ? `<${n} style="${sides[n]}"><color rgb="${argb('ink')}"/></${n}>` : `<${n}/>`;
  return `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`;
}

// Fonts: 0 Plex Sans, 1 Plex Sans bold, 2 title, 3 Plex Mono, 4 Plex Mono bold, 5 head, 6 label, 7 tag, 8 block, 9 own number, 10 own text.
const FONTS = [
  font(FONT_SANS, 10, 'ink'),
  font(FONT_SANS, 10, 'ink', true),
  font(FONT_SANS, 14, 'ink', true),
  font(FONT_MONO, 10, 'ink'),
  font(FONT_MONO, 10, 'ink', true),
  font(FONT_SANS, 8, 'ink', true),
  font(FONT_SANS, 7, 'faint', true),
  font(FONT_MONO, 14, 'ink', true),
  font(FONT_SANS, 11, 'ink', true),
  font(FONT_MONO, 10, 'accent', true),
  font(FONT_SANS, 10, 'accent', true),
];
// Borders: 0 none, 1 head (2 px rule above, 1 px below), 2 title-block label, 3 title-block value.
const BORDERS = [
  border({}),
  border({ top: 'medium', bottom: 'thin' }),
  border({ left: 'thin', right: 'thin', top: 'thin' }),
  border({ left: 'thin', right: 'thin', bottom: 'thin' }),
];

function textXf(style: CellStyle): string {
  switch (style) {
    case 'head':
      return '<xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>';
    case 'headRight':
      return '<xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>';
    case 'label':
      return '<xf numFmtId="0" fontId="6" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>';
    case 'tag':
      return '<xf numFmtId="0" fontId="7" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1"/>';
    default:
      return '<xf numFmtId="0" fontId="8" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1"/>';
  }
}

function stylesXml(): string {
  const custom = [1, 3, 4].map((d) => `<numFmt numFmtId="${164 + d}" formatCode="#,##0.${'0'.repeat(d)}"/>`);
  const xfs: string[] = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  ];
  for (const fontId of [3, 4])
    for (let d = 0; d <= MAX_DECIMALS; d++)
      xfs.push(
        `<xf numFmtId="${numFmtId(d)}" fontId="${fontId}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`,
      );
  for (const s of TEXT_STYLES) xfs.push(textXf(s));
  for (const [numFmt, fontId] of [
    [0, 3],
    [0, 9],
    [49, 0],
    [49, 10],
  ])
    xfs.push(
      `<xf numFmtId="${numFmt}" fontId="${fontId}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`,
    );
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<numFmts count="${custom.length}">${custom.join('')}</numFmts>` +
    `<fonts count="${FONTS.length}">${FONTS.join('')}</fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${argb('sunken')}"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="${BORDERS.length}">${BORDERS.join('')}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

/** XML text: escapes markup characters and drops characters XML 1.0 cannot carry. */
export function xmlText(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex -- XML 1.0 Char production: tab, LF, CR are the allowed controls
      .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

/** Column letters for a 0-based index: 0 → A, 25 → Z, 26 → AA. */
export function columnName(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Valid, unique sheet names (Excel: 1–31 characters, none of `[]:*?/\`, not starting/ending with `'`). */
export function sheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    let base =
      raw
        .replace(/[[\]:*?/\\]/g, '-')
        .replace(/^'+|'+$/g, '')
        .trim() || 'Sheet';
    base = base.slice(0, 31);
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) {
      const suffix = ` (${k})`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function styleIndex(style: CellStyle | undefined): number {
  if (style === 'bold') return 1;
  if (style === 'title') return 2;
  if (style === 'own') return OWN_TEXT;
  const i = TEXT_STYLES.indexOf(style ?? 'plain');
  return i < 0 ? 0 : TEXT_BASE + i;
}

function cellXml(ref: string, cell: Cell, keepText = false): string | undefined {
  if (cell === null || cell === undefined) return undefined;
  if (typeof cell === 'number') cell = { v: cell };
  if (typeof cell === 'string') cell = { v: cell };
  if (typeof cell.v === 'number') {
    if (!Number.isFinite(cell.v)) return `<c r="${ref}" t="inlineStr"><is><t>—</t></is></c>`;
    const c = cell as NumberCell;
    if (c.decimals === 'general')
      return `<c r="${ref}" s="${c.style === 'own' ? GENERAL_OWN : GENERAL}"><v>${String(c.v)}</v></c>`;
    const d = Math.max(0, Math.min(MAX_DECIMALS, Math.round(c.decimals ?? 0)));
    const s = NUMBER_BASE + (c.style === 'bold' || c.style === 'title' ? 1 : 0) * (MAX_DECIMALS + 1) + d;
    return `<c r="${ref}" s="${s}"><v>${String(c.v)}</v></c>`;
  }
  const text = xmlText(cell.v);
  const s = keepText && (cell.style ?? 'plain') === 'plain' ? KEPT_TEXT : styleIndex(cell.style);
  const space = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t${space}>${text}</t></is></c>`;
}

function cellLength(cell: Cell): number {
  if (cell === null || cell === undefined) return 0;
  if (typeof cell === 'number') return String(cell).length + 2;
  if (typeof cell === 'string') return cell.length;
  if (typeof cell.v === 'number') {
    const { decimals } = cell as NumberCell;
    return decimals === 'general'
      ? String(cell.v).length + 2
      : String(Math.round(cell.v)).length + (decimals ?? 0) + 3;
  }
  // Titles span columns; they do not size the first column.
  return cell.style === 'title' ? 0 : cell.v.length;
}

function sheetXml(sheet: Sheet): string {
  const cols = Math.max(0, ...sheet.rows.map((r) => r.length));
  const widths: number[] = [];
  for (let c = 0; c < cols; c++) {
    const given = sheet.widths?.[c];
    if (given !== undefined) widths.push(given);
    else {
      const longest = Math.max(0, ...sheet.rows.map((r) => cellLength(r[c])));
      widths.push(Math.min(80, Math.max(6, longest + 2)));
    }
  }
  const freeze = sheet.freezeRows ?? 0;
  const view =
    freeze > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const colXml = widths.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${sheet.textColumns?.includes(i) ? ` style="${KEPT_TEXT}"` : ''}/>`).join('')}</cols>`
    : '';
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => cellXml(`${columnName(c)}${r + 1}`, cell, sheet.textColumns?.includes(c)))
        .filter((x): x is string => x !== undefined);
      return cells.length ? `<row r="${r + 1}">${cells.join('')}</row>` : '';
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `${view}<sheetFormatPr defaultRowHeight="15"/>${colXml}<sheetData>${rows}</sheetData>` +
    '</worksheet>'
  );
}

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/**
 * Write a workbook (ADR-0004). Sheets keep their order; names are made valid and unique. Returns the
 * `.xlsx` bytes. Pure and deterministic: the same sheets and meta give the same bytes.
 */
export function writeXlsx(sheets: readonly Sheet[], meta: WorkbookMeta = {}): Uint8Array {
  const list = sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }];
  const names = sheetNames(list.map((s) => s.name));
  const files: Record<string, Uint8Array> = {};
  const date = (meta.date ?? '1980-01-01T00:00:00Z').replace(/\.\d+Z$/, 'Z');
  files['[Content_Types].xml'] = utf8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      list
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '</Types>',
  );
  files['_rels/.rels'] = utf8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '</Relationships>',
  );
  files['docProps/core.xml'] = utf8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      (meta.title ? `<dc:title>${xmlText(meta.title)}</dc:title>` : '') +
      (meta.creator ? `<dc:creator>${xmlText(meta.creator)}</dc:creator>` : '') +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${xmlText(date)}</dcterms:created>` +
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${xmlText(date)}</dcterms:modified>` +
      '</cp:coreProperties>',
  );
  files['xl/workbook.xml'] = utf8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${names.map((n, i) => `<sheet name="${xmlText(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
      '</workbook>',
  );
  files['xl/_rels/workbook.xml.rels'] = utf8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      list
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  );
  files['xl/styles.xml'] = utf8(stylesXml());
  list.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = utf8(sheetXml(s));
  });
  return writeZip(files);
}

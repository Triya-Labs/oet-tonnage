// Size tables of attachments in the data book (M9 step 5, ADR-0136): the `attach.*-std` rows an item takes its sizes from
// (KERNEL §5.1). Only the columns the kernel reads are listed, so every number on the page changes a weight. A company
// adds its own row for a size the table lacks; the kernel then picks it like any other.
import { ATTACHMENT_DETAILS, type DatasetIndex, type Part, type ResolvedRow } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { sectionChoices } from '../supports/legs';
import { listTable, type ListSpec } from './datasetTables';
import { readPipeSize } from './pipeSizeText';
import type { BookColumn, BookTable, BookValue } from './table';

/** Insulation up to here (4 in) uses the plain ring, thicker the deeper one. */
const THIN_MM = 101.6;

type More = Partial<BookColumn>;
const col = (id: string, header: StringKey, kind: BookColumn['kind'], more: More = {}): BookColumn => ({
  id,
  header: t(header),
  kind,
  width: 132,
  required: true,
  ...more,
});
/** What the row is for: typed only in a row of the user's own. */
const by = (id: string, header: StringKey, kind: BookColumn['kind'], more: More = {}): BookColumn =>
  col(id, header, kind, { ownRowsOnly: true, ...more });
const pipe = (id: string, header: StringKey, more: More = {}): BookColumn =>
  col(id, header, 'text', { width: 110, read: readPipeSize, show: (v) => (v ? `${v}"` : ''), ...more });

const name =
  (...columns: string[]) =>
  (cells: Readonly<Record<string, BookValue>>): string =>
    ['own', ...columns.map((c) => cells[c])].join('|');

export function attachments(parts: readonly Part[], index: DatasetIndex): BookTable[] {
  const sections = sectionChoices(index).map((c) => ({ value: c.name, label: c.name }));
  const section = (id: string, more: More = {}) =>
    col(id, 'dataBook.col.section', 'text', { width: 170, options: sections, ...more });
  const list = (
    key: string,
    dataset: string,
    spec: Omit<ListSpec, 'id' | 'name' | 'title' | 'source' | 'dataset'>,
  ): BookTable[] =>
    index.datasets.has(dataset)
      ? [
          listTable({
            id: dataset,
            name: t(`dataBook.attach.${key}` as StringKey),
            title: t(`dataBook.attach.${key}Title` as StringKey),
            source: t(`dataBook.attach.${key}Source` as StringKey),
            dataset,
            ...spec,
          }),
        ]
      : [];

  return [
    ...list('bracket', 'attach.pipe-support-std', {
      rowName: name('form', 'nps', 'armMm'),
      columns: [
        by('form', 'dataBook.col.arrangement', 'text', {
          width: 190,
          options: (['1', '2', '3', '5'] as const).map((n) => ({
            value: n,
            label: t(`item.type.support${n}`),
          })),
        }),
        pipe('nps', 'dataBook.col.pipe', { ownRowsOnly: true }),
        by('armMm', 'dataBook.col.shellToPipe', 'length'),
        section('section', { required: false, ownRowsOnly: true }),
        col('massKg', 'dataBook.col.bracketKg', 'itemMass', {
          required: false,
          blank: t('dataBook.attach.fromSection'),
          description: t('dataBook.col.bracketKgHint'),
        }),
        col('spanAM', 'dataBook.col.carries', 'number', {
          required: false,
          blank: t('dataBook.attach.anyLength'),
          description: t('dataBook.col.carriesHint'),
        }),
      ],
    }),
    ...list('guide', 'attach.pipe-guide-std', {
      rowName: name('nps', 'armMm'),
      columns: [
        pipe('nps', 'dataBook.col.pipe', { ownRowsOnly: true }),
        by('armMm', 'dataBook.col.shellToPipe', 'length'),
        col('clipWidthMm', 'dataBook.col.clipWidth', 'thickness'),
        col('clipThkMm', 'dataBook.col.clipThickness', 'thickness'),
        section('outerSection', { required: false, blank: t('item.type.guideBar') }),
        col('maxSpacingM', 'dataBook.col.guideSpacing', 'number'),
      ],
    }),
    ...list('manholeDavit', 'attach.manway-davit-std', {
      rowName: name('manwayNps', 'flangeClass'),
      columns: [
        pipe('manwayNps', 'dataBook.col.manhole', { ownRowsOnly: true }),
        by('flangeClass', 'dataBook.col.classNo', 'text', { width: 110 }),
        pipe('armNps', 'dataBook.col.armPipe'),
        pipe('sleeveNps', 'dataBook.col.sleevePipe'),
      ],
    }),
    ...list('manholeHinge', 'attach.manway-hinge-std', {
      rowName: name('manwayNps', 'flangeClass'),
      columns: [
        pipe('manwayNps', 'dataBook.col.manhole', { ownRowsOnly: true }),
        by('flangeClass', 'dataBook.col.classNo', 'text', { width: 110 }),
        col('pinDiaMm', 'dataBook.col.pinDia', 'thickness'),
        col('tabThkMm', 'dataBook.col.tabThickness', 'thickness'),
        col('tabRadiusMm', 'dataBook.col.tabRadius', 'thickness'),
      ],
    }),
    ...list('topDavit', 'attach.column-davit-std', {
      rowName: name('loadKg', 'reachMaxMm'),
      columns: [
        by('loadKg', 'dataBook.col.loadUpTo', 'itemMass'),
        by('reachMaxMm', 'dataBook.col.reachUpTo', 'length'),
        pipe('nps', 'dataBook.col.pipe'),
        col('schedule', 'dataBook.col.schedule', 'text', {
          width: 110,
          options: ['40', '80'].map((s) => ({ value: s, label: s })),
        }),
      ],
    }),
    ...list('skirtOpening', 'attach.skirt-opening-std', {
      rowName: name('odMm'),
      columns: [
        by('odMm', 'dataBook.col.skirtFrom', 'length'),
        col('accessCount', 'dataBook.col.openings', 'count'),
        col('accessWidthMm', 'dataBook.col.openingWidth', 'length'),
        col('accessHeightMm', 'dataBook.col.openingHeight', 'length'),
        col('ventCount', 'dataBook.col.vents', 'count'),
        pipe('ventNps', 'dataBook.col.ventPipe'),
      ],
    }),
    ...list('insulationRing', 'attach.insulation-ring-std', {
      where: usedRing,
      rowName: name('insulationMm'),
      complete: (cells) => ({ ...cells, form: Number(cells['insulationMm']) > THIN_MM ? '3' : '2' }),
      columns: [
        by('insulationMm', 'dataBook.col.insulationUpTo', 'thickness'),
        col('ringWidthMm', 'dataBook.col.ringWidth', 'thickness'),
        col('ringThkMm', 'dataBook.col.ringThickness', 'thickness'),
        col('gapMm', 'dataBook.col.gapToShell', 'thickness', { zero: true }),
        section('clipSection'),
        col('clipLengthMm', 'dataBook.col.clipLength', 'thickness'),
        col('clipPitchMm', 'dataBook.col.clipSpacing', 'length'),
      ],
    }),
    ...list('lockingStud', 'attach.locking-stud-std', {
      rowName: name('studDiaMm'),
      columns: [
        by('studDiaMm', 'dataBook.col.studUpTo', 'thickness'),
        col('collarOdMm', 'dataBook.col.collarOd', 'thickness'),
        col('collarLengthMm', 'dataBook.col.collarLength', 'thickness'),
      ],
    }),
    ...singles(parts, list),
  ];
}

/** The kernel takes the plain ring up to 4 in of insulation and the deeper one above. */
const usedRing = (r: ResolvedRow): boolean => {
  const mm = Number(r.values['insulationMm']);
  return r.values['form'] === (mm > THIN_MM ? '3' : '2');
};

const detail = (r: ResolvedRow) => `${r.values['item']}|${r.values['dimension']}`;

/** Single sizes that are the same for every vessel, each under the item and the size it fills. */
function singles(
  parts: readonly Part[],
  list: (
    key: string,
    dataset: string,
    spec: Pick<ListSpec, 'where' | 'fixedRows' | 'names' | 'columns'>,
  ) => BookTable[],
): BookTable[] {
  const uses = new Map<string, { item: string; dimension: string }>();
  for (const [id, sizes] of Object.entries(ATTACHMENT_DETAILS)) {
    const part = parts.find((p) => p.id === id);
    for (const [input, key] of Object.entries(sizes)) {
      const label = part?.inputs.find((i) => i.name === input)?.label;
      if (part && label) uses.set(key, { item: part.name, dimension: label });
    }
  }
  return list('single', 'attach.detail-std', {
    where: (r) => uses.has(detail(r)),
    fixedRows: true,
    names: (r) => uses.get(detail(r)) ?? {},
    columns: [
      by('item', 'dataBook.col.item', 'text', { width: 250 }),
      by('dimension', 'dataBook.col.sizeOf', 'text', { width: 210 }),
      col('valueMm', 'dataBook.col.value', 'thickness'),
    ],
  });
}

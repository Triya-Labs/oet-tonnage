// The contents of the data book (ADR-0124): which built-in tables it shows, in which chapter, under which name. A table
// is listed only when its dataset or part is loaded, so removing one from `datasets/` takes it off the page.
import {
  pipeKgPerM,
  MATERIAL_FORMS,
  type DatasetIndex,
  type EvaluationEnvironment,
  type Part,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { bySize, sectionChoices } from '../supports/legs';
import { inputStates, sheetOf, sizeRows, type SizeUnit } from '../supports/sheet';
import { attachments } from './attachmentTables';
import { gridTable, listTable } from './datasetTables';
import { readPipeSize, readTubeSize, sizeNumber } from './pipeSizeText';
import { allowanceBook, costBooks, projectionBook, type RateChoices } from './ruleTables';
import { LIMIT, sizeTable } from './sizeTables';
import type { BookChapter, BookColumn, BookTable, BookValue } from './table';

/** Weight per metre of pipes and tubes is shown for carbon steel, kg/m³, to compare sizes. */
const STEEL = 7850;

const text = (id: string, header: StringKey, more: Partial<BookColumn> = {}): BookColumn => ({
  id,
  header: t(header),
  kind: 'text',
  width: 150,
  ...more,
});
const value = (
  id: string,
  header: StringKey,
  kind: BookColumn['kind'],
  more: Partial<BookColumn> = {},
): BookColumn => ({ id, header: t(header), kind, width: 132, ...more });

const pipeSize = (id = 'nps'): BookColumn =>
  text(id, 'dataBook.col.nps', { key: true, width: 110, read: readPipeSize, show: (v) => `${v ?? ''}"` });

// ── flanges ────────────────────────────────────────────────────────────────────────────────────

const MAKERS: readonly { dataset: string; name: StringKey }[] = [
  { dataset: 'flange.texasflange', name: 'dataBook.maker.texasflange' },
  { dataset: 'flange.weldbend', name: 'dataBook.maker.weldbend' },
];
const FLANGES: readonly { type: string; name: StringKey }[] = [
  { type: 'WN', name: 'dataBook.flange.WN' },
  { type: 'SO', name: 'dataBook.flange.SO' },
  { type: 'BL', name: 'dataBook.flange.BL' },
  { type: 'SW', name: 'dataBook.flange.SW' },
  { type: 'TH', name: 'dataBook.flange.TH' },
  { type: 'LJ', name: 'dataBook.flange.LJ' },
  { type: 'LWN', name: 'dataBook.flange.LWN' },
  { type: 'WN-B', name: 'dataBook.flange.WN-B' },
  { type: 'BL-B', name: 'dataBook.flange.BL-B' },
];

function flanges(index: DatasetIndex): BookTable[] {
  return MAKERS.flatMap(({ dataset, name }) => {
    const rows = [...(index.datasets.get(dataset)?.rows.keys() ?? [])].map((k) => k.split('|'));
    return FLANGES.flatMap(({ type, name: typeName }) => {
      const classes = [...new Set(rows.filter((r) => r[2] === type).map((r) => r[1]!))];
      if (classes.length === 0) return [];
      const maker = t(name);
      return [
        gridTable({
          id: `${dataset}:${type}`,
          name: t('dataBook.flange.name', { type: t(typeName), maker }),
          title: t('dataBook.flange.title', { type: t(typeName) }),
          source: t('dataBook.flange.source', { maker }),
          dataset,
          size: pipeSize(),
          across: classes
            .sort((a, b) => Number(a) - Number(b))
            .map((c) => ({ value: c, header: t('dataBook.col.class', { cls: c }) })),
          key: (nps, cls) => [nps, cls, type],
          split: (key) => {
            const [size, across, kind] = key.split('|');
            return kind === type && size && across ? { size, across } : undefined;
          },
          value: 'massKg',
          kind: 'itemMass',
        }),
      ];
    });
  });
}

// ── pipes, tubes, fittings, bolting ────────────────────────────────────────────────────────────

const perMetre = (od: BookValue | undefined, wall: BookValue | undefined): BookValue =>
  typeof od === 'number' && typeof wall === 'number' && od > 2 * wall ? pipeKgPerM(od, wall, STEEL) : null;

const roundTube = (): BookColumn[] => [
  value('odMm', 'dataBook.col.od', 'thickness', { required: true }),
  value('wallMm', 'dataBook.col.wall', 'thickness', { required: true }),
  value('kgPerM', 'dataBook.col.steelPerMetre', 'linearMass', {
    of: (c) => perMetre(c['odMm'], c['wallMm']),
    description: t('dataBook.col.steelPerMetreHint'),
  }),
];

const pipes = (): BookTable =>
  listTable({
    id: 'pipe.b36',
    name: t('dataBook.pipe.name'),
    title: t('dataBook.pipe.title'),
    source: t('dataBook.pipe.source'),
    dataset: 'pipe.b36',
    columns: [
      pipeSize(),
      text('schedule', 'dataBook.col.schedule', { key: true, width: 110 }),
      ...roundTube(),
    ],
  });

const tubes = (): BookTable =>
  listTable({
    id: 'tube.tema',
    name: t('dataBook.tube.name'),
    title: t('dataBook.tube.title'),
    source: t('dataBook.tube.source'),
    dataset: 'tube.tema',
    columns: [
      text('odIn', 'dataBook.col.tubeSize', {
        key: true,
        width: 110,
        read: readTubeSize,
        show: (v) => `${v ?? ''}"`,
      }),
      text('bwg', 'dataBook.col.bwg', { key: true, width: 110 }),
      ...roundTube(),
    ],
  });

const FITTINGS: readonly { kind: string; name: StringKey }[] = [
  { kind: 'ELBOW90', name: 'dataBook.fitting.ELBOW90' },
  { kind: 'ELBOW45', name: 'dataBook.fitting.ELBOW45' },
  { kind: 'TEE', name: 'dataBook.fitting.TEE' },
  { kind: 'CAP', name: 'dataBook.fitting.CAP' },
  { kind: 'RETURNBEND', name: 'dataBook.fitting.RETURNBEND' },
];
const FITTING_SCHEDULES = ['STD', '40', 'XS', '80', 'XXS'] as const;

const fittings = (): BookTable[] =>
  FITTINGS.map(({ kind, name }) =>
    gridTable({
      id: `fitting.b169:${kind}`,
      name: t(name),
      title: t('dataBook.fitting.title', { name: t(name) }),
      source: t('dataBook.fitting.source'),
      dataset: 'fitting.b169',
      size: pipeSize(),
      across: FITTING_SCHEDULES.map((s) => ({ value: s, header: t('dataBook.col.sch', { schedule: s }) })),
      key: (nps, schedule) => [kind, nps, schedule],
      split: (key) => {
        const [k, size, across] = key.split('|');
        return k === kind && size && across ? { size, across } : undefined;
      },
      value: 'massKg',
      kind: 'itemMass',
    }),
  );

const BOLTING: readonly { dataset: string; name: StringKey; source: StringKey }[] = [
  { dataset: 'bolting.b165', name: 'dataBook.bolting.name', source: 'dataBook.bolting.source' },
  { dataset: 'bolting.b1647a', name: 'dataBook.bolting.nameA', source: 'dataBook.bolting.sourceA' },
  { dataset: 'bolting.b1647b', name: 'dataBook.bolting.nameB', source: 'dataBook.bolting.sourceB' },
];

const bolting = ({ dataset, name, source }: (typeof BOLTING)[number]): BookTable =>
  listTable({
    id: dataset,
    name: t(name),
    title: t('dataBook.bolting.title'),
    source: t(source),
    dataset,
    columns: [
      pipeSize(),
      text('cls', 'dataBook.col.classNo', { key: true, width: 90 }),
      value('count', 'dataBook.col.bolts', 'count', { required: true }),
      value('boltDiaMm', 'dataBook.col.boltDia', 'thickness', { required: true }),
      value('studLenMm', 'dataBook.col.studLength', 'thickness', { required: true }),
      value('nutAfMm', 'dataBook.col.nutAf', 'thickness', { required: true }),
      value('nutHMm', 'dataBook.col.nutH', 'thickness', { required: true }),
    ],
  });

// ── steel sections ─────────────────────────────────────────────────────────────────────────────

const SECTIONS: readonly { dataset: string; region: StringKey; source: StringKey }[] = [
  { dataset: 'section.is', region: 'dataBook.section.is', source: 'dataBook.section.isSource' },
  { dataset: 'section.is-hollow', region: 'dataBook.section.is', source: 'dataBook.section.hollowSource' },
  { dataset: 'section.eu', region: 'dataBook.section.eu', source: 'dataBook.section.euSource' },
  { dataset: 'section.us', region: 'dataBook.section.us', source: 'dataBook.section.usSource' },
];

const sections = (index: DatasetIndex): BookTable[] =>
  SECTIONS.flatMap(({ dataset, region, source }) => {
    const rows = index.datasets.get(dataset)?.rows;
    if (!rows) return [];
    const series = [...new Set([...rows.values()].map((r) => String(r.values['series'] ?? '')))].filter(
      Boolean,
    );
    return series.map((s) => {
      const name = t('dataBook.section.name', { region: t(region), series: s });
      return listTable({
        id: `${dataset}:${s}`,
        name,
        title: t('dataBook.section.title', { name }),
        source: t(source),
        dataset,
        where: (r) => String(r.values['series'] ?? '') === s,
        fixed: { series: s },
        order: bySize.compare,
        columns: [
          text('designation', 'dataBook.col.section', { key: true, width: 200 }),
          value('kgPerM', 'dataBook.col.perMetre', 'linearMass', { required: true }),
        ],
      });
    });
  });

// ── materials ──────────────────────────────────────────────────────────────────────────────────

const slug = (s: BookValue | undefined) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function materials(index: DatasetIndex): BookTable[] {
  const rows = [...(index.datasets.get('materials')?.rows.values() ?? [])];
  if (rows.length === 0) return [];
  const families = rows
    .filter((r) => r.values['kind'] === 'family')
    .map((r) => ({ value: r.key, label: String(r.values['name'] ?? r.key) }));
  const id = text('id', 'dataBook.col.material', { key: true });
  const named = (
    kind: 'family' | 'spec',
    columns: BookColumn[],
    name: StringKey,
    title: StringKey,
    source: StringKey,
  ) => {
    const inner = listTable({
      id: `materials:${kind}`,
      name: t(name),
      title: t(title),
      source: t(source),
      dataset: 'materials',
      where: (r) => r.values['kind'] === kind,
      fixed: { kind },
      columns: [id, ...columns],
    });
    // The id is made from the name; it is never shown.
    return {
      ...inner,
      columns,
      add: (data, scope, cells, newId) =>
        inner.add!(
          data,
          scope,
          { ...cells, id: slug(cells['name']) ? `own-${slug(cells['name'])}` : null },
          newId,
        ),
    } satisfies BookTable;
  };
  return [
    named(
      'family',
      [
        text('name', 'dataBook.col.material', { required: true, ownRowsOnly: true, width: 220 }),
        value('density', 'dataBook.col.density', 'density', { required: true }),
        text('aliases', 'dataBook.col.alsoCalled', { width: 260 }),
      ],
      'dataBook.material.family',
      'dataBook.material.familyTitle',
      'dataBook.material.familySource',
    ),
    named(
      'spec',
      [
        text('name', 'dataBook.col.grade', { required: true, ownRowsOnly: true, width: 200 }),
        text('familyId', 'dataBook.col.material', {
          required: true,
          ownRowsOnly: true,
          options: families,
          width: 200,
        }),
        text('form', 'dataBook.col.form', {
          required: true,
          ownRowsOnly: true,
          options: MATERIAL_FORMS.map((f) => ({ value: f, label: t(`dataBook.form.${f}` as StringKey) })),
          width: 110,
        }),
        value('density', 'dataBook.col.density', 'density', { blank: t('dataBook.material.asMaterial') }),
        text('aliases', 'dataBook.col.alsoCalled', { width: 200 }),
      ],
      'dataBook.material.spec',
      'dataBook.material.specTitle',
      'dataBook.material.specSource',
    ),
  ];
}

// ── weights per metre, square metre and cubic metre ────────────────────────────────────────────

const RATES: readonly { group: string; column: string; kind: BookColumn['kind']; header: StringKey }[] = [
  { group: 'platform', column: 'kgPerM2', kind: 'arealMass', header: 'dataBook.col.perArea' },
  { group: 'trays', column: 'kgPerM2', kind: 'arealMass', header: 'dataBook.col.perArea' },
  { group: 'packing', column: 'kgPerM3', kind: 'density', header: 'dataBook.col.perVolume' },
  { group: 'demister', column: 'kgPerM3', kind: 'density', header: 'dataBook.col.perVolume' },
  { group: 'insulation', column: 'kgPerM3', kind: 'density', header: 'dataBook.col.perVolume' },
  { group: 'cladding', column: 'kgPerM2', kind: 'arealMass', header: 'dataBook.col.perArea' },
  { group: 'fireproofing', column: 'kgPerM3', kind: 'density', header: 'dataBook.col.perVolume' },
  { group: 'handrail', column: 'kgPerM', kind: 'linearMass', header: 'dataBook.col.perMetre' },
  { group: 'ladder', column: 'kgPerM', kind: 'linearMass', header: 'dataBook.col.perMetre' },
  { group: 'dimple', column: 'tMm', kind: 'thickness', header: 'dataBook.col.sheet' },
];

const rates = (index: DatasetIndex): BookTable[] =>
  RATES.filter((r) => index.datasets.has(`preset.${r.group}`)).map((r) => {
    const name = t(`dataBook.rate.${r.group}` as StringKey);
    return listTable({
      id: `preset.${r.group}`,
      name,
      title: name,
      source: t('dataBook.rate.source'),
      dataset: `preset.${r.group}`,
      columns: [
        text('key', 'dataBook.col.item', { key: true, width: 320 }),
        value(r.column, r.header, r.kind, { required: true }),
      ],
    });
  });

// ── supports ───────────────────────────────────────────────────────────────────────────────────

const UNIT: Readonly<Record<SizeUnit, BookColumn['kind']>> = {
  length: 'thickness',
  thickness: 'thickness',
  count: 'count',
  deg: 'number',
  linearMass: 'linearMass',
  pipe: 'number',
  none: 'number',
};

const SUPPORTS: readonly { part: string; table: string; id: string; limit: StringKey }[] = [
  { part: 'builtin.saddle-set', table: 'saddle_sizes', id: 'saddle', limit: 'dataBook.col.odUpTo' },
  { part: 'builtin.leg-set', table: 'leg_sizes', id: 'leg', limit: 'dataBook.col.odUpTo' },
  { part: 'builtin.support-lugs', table: 'lug_sizes', id: 'bracket', limit: 'dataBook.col.odUpTo' },
  { part: 'builtin.skirt-base', table: 'skirt_sizes', id: 'skirt', limit: 'dataBook.col.boltUpTo' },
  { part: 'builtin.skirt-base', table: 'skirt_bolts', id: 'skirtBolts', limit: 'dataBook.col.skirtUpTo' },
];

/** Sizes the drawing of the support letters the same way for every arrangement get their letter in the head. */
function sizeColumns(part: Part, table: string, index: DatasetIndex): BookColumn[] {
  const sheet = sheetOf(part.id);
  const lettered =
    sheet && !sheet.sizes.some((s) => s.drawn && s.show)
      ? sizeRows(sheet, inputStates(part, { partId: part.id, partVersion: part.version, qty: 1 }, undefined))
      : [];
  const names = [
    ...new Set(part.tables!.find((x) => x.name === table)!.rows.flatMap((r) => Object.keys(r.values))),
  ];
  const place = (n: string) => {
    const i = sheet?.sizes.findIndex((s) => s.input === n) ?? -1;
    return i < 0 ? -1 : i;
  };
  const columns = names
    .sort((a, b) => place(a) - place(b))
    .map((n): BookColumn => {
      const def = sheet?.sizes.find((s) => s.input === n);
      const letter = lettered.find((r) => r.def.input === n)?.letter;
      const name = def ? t(def.label) : t(`dataBook.size.${n}` as StringKey);
      const choice = sheet?.choice?.input === n ? sheet.choice : undefined;
      return {
        id: n,
        header: letter ? `${letter} ${name}` : name,
        kind: choice ? 'text' : def ? UNIT[def.unit] : 'number',
        width: choice ? 190 : 124,
        zero: true,
        ...(def?.zero && { description: t('dataBook.size.zero', { means: t(def.zero) }) }),
        ...(choice && {
          options: choice.options.map((o) => ({ value: String(o.value), label: t(o.label) })),
        }),
        ...(n === 'NPS_leg' && { show: (v: BookValue) => (v ? `${v}"` : '—'), read: readLegPipe }),
      };
    });
  const steel = (part.sections ?? []).map((s): BookColumn => ({
    id: s.name,
    header: t('dataBook.col.section'),
    kind: 'text',
    width: 170,
    options: sectionChoices(index).map((c) => ({ value: c.name, label: c.name })),
  }));
  return [...steel, ...columns];
}

const readLegPipe: NonNullable<BookColumn['read']> = (typed) => {
  if (typed.trim() === '—' || typed.trim() === '0') return { ok: true, value: 0 };
  const r = readPipeSize(typed);
  if (!r.ok || typeof r.value !== 'string') return r;
  return { ok: true, value: sizeNumber(r.value) };
};

const supports = (parts: readonly Part[], index: DatasetIndex): BookTable[] =>
  SUPPORTS.flatMap(({ part: id, table, id: key, limit }) => {
    const part = parts.find((p) => p.id === id && p.tables?.some((x) => x.name === table));
    if (!part) return [];
    return [
      sizeTable({
        id: `support:${key}`,
        name: t(`dataBook.support.${key}` as StringKey),
        title: t(`dataBook.support.${key}Title` as StringKey),
        source: t(`dataBook.support.${key}Source` as StringKey),
        part,
        table,
        columns: [
          value(LIMIT, limit, 'thickness', {
            key: true,
            required: true,
            width: 124,
            blank: t('dataBook.andLarger'),
          }),
          ...sizeColumns(part, table, index),
        ],
        ...(key === 'leg' && {
          // A leg is a pipe or a steel section: picking a section takes the pipe away.
          along: (column: string): Readonly<Record<string, number>> =>
            column === 'section' ? { NPS_leg: 0 } : {},
        }),
      }),
    ];
  });

// ── allowable stress and rules ─────────────────────────────────────────────────────────────────

const stress = (): BookTable =>
  listTable({
    id: 'stress.sec2d-small',
    name: t('dataBook.stress.name'),
    title: t('dataBook.stress.title'),
    source: t('dataBook.stress.source'),
    dataset: 'stress.sec2d-small',
    columns: [
      text('spec', 'dataBook.col.grade', { key: true, width: 200 }),
      text('temp', 'dataBook.col.temp', { key: true, width: 140 }),
      value('stressMPa', 'dataBook.col.stress', 'number', { required: true }),
    ],
    complete: (cells) => {
      const c = /^(-?\d+(?:\.\d+)?)\s*°?\s*c?$/i.exec(String(cells['temp']).trim());
      return c ? { ...cells, temp: `${c[1]} C`, tempC: Number(c[1]) } : { ...cells };
    },
  });

const rules = (index: DatasetIndex): BookTable[] => [
  ...(index.datasets.has('rules.tank')
    ? [
        listTable({
          id: 'rules.tank',
          name: t('dataBook.rules.tank'),
          title: t('dataBook.rules.tankTitle'),
          source: t('dataBook.rules.tankSource'),
          dataset: 'rules.tank',
          fixedRows: true,
          columns: [
            text('key', 'dataBook.col.rule', { key: true, width: 300 }),
            value('dMaxMm', 'dataBook.col.tankUpTo', 'length'),
            value('value', 'dataBook.col.value', 'number'),
            text('unit', 'dataBook.col.unit', { ownRowsOnly: true, width: 100 }),
            text('section', 'dataBook.col.section', {
              options: sectionChoices(index).map((c) => ({ value: c.name, label: c.name })),
              width: 170,
            }),
          ],
        }),
      ]
    : []),
];

function rateChoices(index: DatasetIndex): RateChoices {
  const rows = [...(index.datasets.get('materials')?.rows.values() ?? [])];
  const of = (kind: string) =>
    rows
      .filter((r) => r.values['kind'] === kind)
      .map((r) => ({ value: r.key, label: String(r.values['name'] ?? r.key) }));
  return { families: of('family'), grades: of('spec') };
}

/** Every chapter, with the tables of the loaded datasets and parts. */
export function bookChapters(env: EvaluationEnvironment): BookChapter[] {
  const index = env.datasets;
  if (!index) return [];
  const has = (name: string, make: () => BookTable[]) => (index.datasets.has(name) ? make() : []);
  const chapters: BookChapter[] = [
    { id: 'flanges', name: 'dataBook.chapter.flanges', tables: flanges(index) },
    {
      id: 'pipes',
      name: 'dataBook.chapter.pipes',
      tables: [...has('pipe.b36', () => [pipes()]), ...has('fitting.b169', fittings)],
    },
    { id: 'tubes', name: 'dataBook.chapter.tubes', tables: has('tube.tema', () => [tubes()]) },
    {
      id: 'bolting',
      name: 'dataBook.chapter.bolting',
      tables: BOLTING.flatMap((b) => has(b.dataset, () => [bolting(b)])),
    },
    { id: 'sections', name: 'dataBook.chapter.sections', tables: sections(index) },
    { id: 'materials', name: 'dataBook.chapter.materials', tables: materials(index) },
    {
      id: 'supports',
      name: 'dataBook.chapter.supports',
      tables: supports(env.parts?.builtin ?? [], index),
    },
    {
      id: 'attachments',
      name: 'dataBook.chapter.attachments',
      tables: attachments(env.parts?.builtin ?? [], index),
    },
    { id: 'rates', name: 'dataBook.chapter.rates', tables: rates(index) },
    {
      id: 'project',
      name: 'dataBook.chapter.project',
      tables: [projectionBook(), allowanceBook()],
    },
    { id: 'cost', name: 'dataBook.chapter.cost', tables: costBooks(rateChoices(index)) },
    {
      id: 'stress',
      name: 'dataBook.chapter.stress',
      tables: has('stress.sec2d-small', () => [stress()]),
    },
    { id: 'rules', name: 'dataBook.chapter.rules', tables: rules(index) },
  ];
  return chapters.filter((c) => c.tables.length > 0);
}

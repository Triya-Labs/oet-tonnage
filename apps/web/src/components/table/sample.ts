// Sample nozzle rows and columns for the EditableTable tests and the component lab (`lab.html`).
// They exercise every column kind; they are not the Nozzles tab (M3.4), which builds its columns
// from the model and datasets. No weights here: the computed column only converts units via core.

import { display, type UnitSystem } from '@oet/tonnage-core';
import { t } from '../../app/i18n';
import { unitVars } from '../../app/unitText';
import {
  checkboxColumn,
  computedColumn,
  integerColumn,
  quantityColumn,
  selectColumn,
  textColumn,
  type Column,
  type SelectOption,
} from './columns';
import { tf } from './text';

export interface SampleNozzle {
  id: string;
  mark: string | null;
  qty: number | null;
  nps: string | null;
  rating: string | null;
  type: string | null;
  schedule: string | null;
  /** mm */
  projection: number | null;
  blind: boolean;
}

const NPS = ['1/2', '3/4', '1', '1 1/2', '2', '3', '4', '6', '8', '10', '12', '14', '16', '18', '20', '24'];
export const NPS_OPTIONS: readonly SelectOption[] = NPS.map((v) => ({
  value: v,
  label: v,
  aliases: [`${v}"`, `${v} in`, `NPS ${v}`],
}));
export const RATING_OPTIONS: readonly SelectOption[] = ['150', '300', '600', '900', '1500', '2500'].map(
  (v) => ({ value: v, label: v, aliases: [`${v}#`, `#${v}`, `class ${v}`, `cl ${v}`] }),
);
export const TYPE_OPTIONS: readonly SelectOption[] = [
  { value: 'WN', label: 'WN', aliases: ['weld neck', 'welding neck'] },
  { value: 'SO', label: 'SO', aliases: ['slip on', 'slip-on'] },
  { value: 'LWN', label: 'LWN', aliases: ['long weld neck'] },
  { value: 'LJ', label: 'LJ', aliases: ['lap joint'] },
];
export const SCHEDULE_OPTIONS: readonly SelectOption[] = ['STD', 'XS', '40', '80', '160', 'XXS'].map((v) => ({
  value: v,
  label: v,
  aliases: [`sch ${v}`],
}));

export function sampleColumns(unitSystem: UnitSystem = 'metric'): Column<SampleNozzle>[] {
  return [
    textColumn<SampleNozzle>({
      id: 'mark',
      field: 'mark',
      header: t('lab.col.mark'),
      width: 72,
      required: true,
      aliases: ['nozzle', 'tag', 'item'],
      validate: (value, row, rows) =>
        rows.some((r) => r.id !== row.id && r.mark === value)
          ? tf('lab.error.duplicateMark', { mark: String(value) })
          : undefined,
    }),
    integerColumn<SampleNozzle>({
      id: 'qty',
      field: 'qty',
      header: t('lab.col.qty'),
      width: 56,
      min: 1,
      required: true,
      aliases: ['quantity', 'no', 'nos'],
    }),
    selectColumn<SampleNozzle>({
      id: 'nps',
      field: 'nps',
      header: t('lab.col.nps'),
      width: 80,
      options: NPS_OPTIONS,
      required: true,
      aliases: ['size', 'dn'],
    }),
    selectColumn<SampleNozzle>({
      id: 'rating',
      field: 'rating',
      header: t('lab.col.rating'),
      width: 72,
      options: RATING_OPTIONS,
      aliases: ['rating', 'cls'],
    }),
    selectColumn<SampleNozzle>({
      id: 'type',
      field: 'type',
      header: t('lab.col.type'),
      width: 72,
      options: TYPE_OPTIONS,
      aliases: ['flange', 'flange type', 'facing'],
    }),
    selectColumn<SampleNozzle>({
      id: 'schedule',
      field: 'schedule',
      header: t('lab.col.schedule'),
      width: 84,
      options: SCHEDULE_OPTIONS,
      aliases: ['sch', 'thk'],
    }),
    quantityColumn<SampleNozzle>({
      id: 'projection',
      field: 'projection',
      header: t('lab.col.projection'),
      description: t('lab.col.projectionDescription', unitVars(unitSystem)),
      width: 104,
      quantity: 'length',
      unitSystem,
      above: 0,
      aliases: ['proj', 'standout'],
    }),
    checkboxColumn<SampleNozzle>({
      id: 'blind',
      field: 'blind',
      header: t('lab.col.blind'),
      width: 64,
    }),
    computedColumn<SampleNozzle>({
      id: 'projectionIn',
      header: t('lab.col.projectionIn'),
      unit: 'in',
      description: t('lab.col.projectionInDescription'),
      width: 96,
      get: (row) => row.projection,
      format: (value) => (typeof value === 'number' ? display(value, 'length', 'imperial').text : '—'),
      basis: (row) =>
        row.projection === null
          ? undefined
          : tf('lab.basis.projectionIn', {
              mm: display(row.projection, 'length', 'metric').text,
              step: '1/8',
            }),
    }),
  ];
}

/** Deterministic ids for tests and the lab: `n-0001`, `n-0002`, … */
export function sampleIds(prefix = 'n'): () => string {
  let next = 0;
  return () => `${prefix}-${String(++next).padStart(4, '0')}`;
}

export function blankNozzle(id: string): SampleNozzle {
  return {
    id,
    mark: null,
    qty: 1,
    nps: null,
    rating: '150',
    type: 'WN',
    schedule: null,
    projection: 200,
    blind: false,
  };
}

export function sampleNozzles(): SampleNozzle[] {
  return [
    { ...blankNozzle('n-a'), mark: 'N1', nps: '6', schedule: '40' },
    { ...blankNozzle('n-b'), mark: 'N2', nps: '3', schedule: '80', projection: 150 },
    { ...blankNozzle('n-c'), mark: 'M1', nps: '24', schedule: 'STD', projection: 250, blind: true },
  ];
}

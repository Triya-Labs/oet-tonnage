// The size tables of a part of one's own (M9 step 7, ADR-0145), under its named sizes: which size picks the row, which
// sizes the table gives, and the rows themselves in the one grid, so a table is pasted from Excel as it is.
import type { LookupTable, PartInput } from '@oet/tonnage-core';
import { useId, useState } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type CellValue, type Column, type ParseResult } from '../components/table';
import { tf } from '../components/table/text';
import { useSheet } from './context';
import { labelOf, numberText, problemOf, readText, unitOfInput, unitText } from './sheet';
import { Choice } from './SizeBox';
import {
  addTable,
  columnsOf,
  dropTable,
  fromTables,
  keyChoices,
  keyLabel,
  nextRow,
  rowsOfTable,
  setTable,
  tableSizes,
  withColumn,
  withKey,
  withRows,
  type TableRow,
} from './sizeTable';
import styles from './CustomPart.module.css';

export function SizeTables({ tank }: { tank: boolean }) {
  const { part, bindings, evaluation, edit } = useSheet();
  const [refused, setRefused] = useState<string>();
  const now = (name: string) => evaluation?.expansion.inputs.find((i) => i.name === name)?.value;
  const given = fromTables(part);
  const start = addTable(part, bindings, now);
  const canStart = start !== part && tableSizes(part).some((i) => !given.has(i.name));
  const tables = part.tables ?? [];
  if (tables.length === 0 && !canStart) return null;
  const change = (next: LookupTable, name: string) => {
    const made = setTable(part, name, next, bindings);
    const why = problemOf(made);
    setRefused(why);
    if (!why) edit((p) => setTable(p, name, next, bindings));
  };
  return (
    <section className={styles.sizesPanel} aria-label={t('customPart.table.title')} data-testid="part-tables">
      {tables.map((table) => (
        <OneTable
          key={table.name}
          table={table}
          tank={tank}
          now={now}
          refuse={setRefused}
          change={(next) => change(next, table.name)}
          drop={() => edit((p) => dropTable(p, table.name, now, bindings))}
        />
      ))}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      {canStart && (
        <p className={styles.note}>
          {tables.length === 0 && `${t('customPart.table.hint')} `}
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              setRefused(undefined);
              edit((p) => addTable(p, bindings, now));
            }}
          >
            {t(tables.length === 0 ? 'customPart.table.add' : 'customPart.table.addAnother')}
          </button>
        </p>
      )}
    </section>
  );
}

function OneTable({
  table,
  tank,
  now,
  refuse,
  change,
  drop,
}: {
  table: LookupTable;
  tank: boolean;
  now: (name: string) => number | undefined;
  refuse: (why: string | undefined) => void;
  change: (next: LookupTable) => void;
  drop: () => void;
}) {
  const { part, bindings, evaluation, units } = useSheet();
  const id = useId();
  const choices = keyChoices(part, bindings, tank);
  const key = keyLabel(part, table, choices);
  const keyInput = part.inputs.find((i) => i.name === table.keyInput);
  const keyUnit = keyInput?.unit ?? 'mm';
  const given = columnsOf(table);
  const elsewhere = fromTables(part);
  const offered = tableSizes(part).filter((i) => given.includes(i.name) || !elsewhere.has(i.name));
  const inUse = evaluation?.expansion.inputs.find((i) => i.table?.name === table.name)?.table;
  const rows = rowsOfTable(table);
  // A company standard or a value typed in the data book can stand in for this table; then no row of it is in use.
  const replaced = inUse?.pack ? 'standard' : inUse?.own ? 'own' : undefined;
  const used = inUse && !replaced ? rows.find((r) => r.id === `k${inUse.rowKey}`) : undefined;

  const number = (
    unit: PartInput['unit'],
    spec: Pick<Column<TableRow>, 'id' | 'header'> & {
      get: (r: TableRow) => number | null;
      set: (r: TableRow, v: number | null) => TableRow;
      empty: string;
    },
  ): Column<TableRow> => {
    const box = unitOfInput({ unit });
    const shown = unitText(box, units);
    return {
      id: spec.id,
      header: spec.header,
      ...(shown && { unit: shown }),
      kind: 'number',
      width: 132,
      get: (r): CellValue => spec.get(r),
      format: (v) => (typeof v === 'number' ? numberText(v, box, units) : spec.empty),
      parse: (text): ParseResult => {
        if (text.trim() === '' || text.trim() === spec.empty) return { ok: true, value: null };
        const r = readText(text, box, part, []);
        if (!r.ok) return r;
        return typeof r.value === 'number'
          ? { ok: true, value: r.value }
          : { ok: false, message: t('customPart.error.plainNumber') };
      },
      set: (r, v) => spec.set(r, typeof v === 'number' ? v : null),
    };
  };
  const columns: Column<TableRow>[] = [
    number(keyUnit, {
      id: 'limit',
      header: table.mode === 'exact' ? key : tf('customPart.table.upTo', { size: key }),
      get: (r) => r.limit,
      set: ({ bound: _b, ...r }, limit) => ({ ...r, limit }),
      empty: table.mode === 'exact' ? '—' : t('customPart.table.larger'),
    }),
    ...given.flatMap((name) => {
      const input = part.inputs.find((i) => i.name === name);
      return input
        ? [
            number(input.unit, {
              id: name,
              header: labelOf(input),
              get: (r) => r.values[name] ?? null,
              set: (r, v) => {
                const { [name]: _drop, ...values } = r.values;
                return { ...r, values: v === null ? values : { ...values, [name]: v } };
              },
              empty: '—',
            }),
          ]
        : [];
    }),
  ];
  const size = (v: number) =>
    `${numberText(v, unitOfInput({ unit: keyUnit }), units)} ${unitText(unitOfInput({ unit: keyUnit }), units)}`.trim();

  return (
    <div className={styles.sizeTable}>
      <div className={styles.ownHead}>
        <h3 className={styles.groupLabel}>{t('customPart.table.title')}</h3>
        <button type="button" className={styles.link} onClick={drop}>
          {t('customPart.table.drop')}
        </button>
      </div>
      <div className={styles.tableSetup}>
        <Choice
          label={t('customPart.table.pickedBy')}
          value={table.keyInput}
          options={[
            ...(choices.some((c) => c.name === table.keyInput)
              ? []
              : [{ value: table.keyInput, label: key }]),
            ...choices.filter((c) => !given.includes(c.name)).map((c) => ({ value: c.name, label: c.label })),
          ]}
          onChange={(name) => {
            const chosen = choices.find((c) => c.name === name);
            const size = (chosen?.binding && bindings[chosen.binding]) ?? now(name) ?? 0;
            change(withKey(part, table, name, size));
          }}
        />
        <fieldset className={styles.tableSizes}>
          <legend className={styles.fieldLabel}>{t('customPart.table.gives')}</legend>
          {offered.map((i) => {
            const on = given.includes(i.name);
            return (
              <label key={i.name} htmlFor={`${id}-${i.name}`}>
                <input
                  id={`${id}-${i.name}`}
                  type="checkbox"
                  checked={on}
                  disabled={on && given.length === 1}
                  onChange={() =>
                    change(withColumn(table, i.name, on ? undefined : (now(i.name) ?? i.default)))
                  }
                />
                {labelOf(i)}
              </label>
            );
          })}
        </fieldset>
      </div>
      <div className={styles.tableGrid} style={{ height: 40 + Math.min(rows.length, 9) * 30 + 72 }}>
        <EditableTable<TableRow>
          label={t('customPart.table.title')}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          keepOrder
          createRow={() => nextRow(table)}
          highlightRowId={used?.id}
          onChange={(next) => {
            const made = withRows(table, next);
            if (made) change(made);
            else refuse(t(next.length === 0 ? 'customPart.table.lastRow' : 'customPart.table.twice'));
          }}
        />
      </div>
      {inUse && used && (
        <p className={styles.note} role="status" data-testid="table-row-used">
          {used.limit === null
            ? tf('customPart.table.usedLast', { size: key, now: size(inUse.key) })
            : tf(table.mode === 'exact' ? 'customPart.table.usedExact' : 'customPart.table.used', {
                size: key,
                now: size(inUse.key),
                limit: size(used.limit),
              })}
          {table.upTo !== undefined && inUse.key > table.upTo && ` ${t('customPart.table.above')}`}
        </p>
      )}
      {replaced && (
        <p className={styles.note} role="status" data-testid="table-row-used">
          {t(`customPart.table.replaced.${replaced}`)}
        </p>
      )}
      {!inUse && (
        <p className={styles.error} role="status" data-testid="table-row-used">
          {tf('customPart.table.noRow', { size: key })}
        </p>
      )}
    </div>
  );
}

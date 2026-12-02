// The tables of a diff (PRD §18, ADR-0033, ADR-0094): per-bucket weights, changed lines (tinted by what
// changed) and, when both sides carry a rate card, the cost delta. Lifted out of the revisions dialog so the
// package and project compare shows the same grids. Read-only `EditableTable`s over the kernel's
// `EquipmentDiff` / `CostDiff`.
import type { CostDiff, EquipmentDiff } from '@oet/tonnage-core';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { t, type StringKey } from '../app/i18n';
import { EditableTable } from '../components/table';
import {
  costColumns,
  costRows,
  gridHeight,
  lineColumns,
  lineRows,
  weightColumns,
  weightRows,
  type CostRow,
  type LineRow,
  type WeightRow,
} from './diffRows';
import type { Fmt } from './format';
import styles from './Compare.module.css';

const tone = (r: LineRow) => r.kind;

/** The per-bucket weight grid, the changed-line grid (or "nothing changed") and the cost grid of one equipment. */
export function EquipmentDiffTables({
  diff,
  cost,
  from,
  to,
  f,
  weightsKey = 'rev.compare.weights',
  summary,
  showLines = true,
}: {
  diff: EquipmentDiff;
  /** Per-unit cost delta; the grid is left out when absent. */
  cost?: CostDiff | undefined;
  from: string;
  to: string;
  f: Fmt;
  weightsKey?: StringKey;
  /** Text above the grids (changed inputs, line counts). */
  summary?: ReactNode;
  /** False for equipment on one side only: there is nothing to compare line by line. */
  showLines?: boolean;
}) {
  const wCols = useMemo(() => weightColumns(f), [f]);
  const lCols = useMemo(() => lineColumns(f), [f]);
  const cCols = useMemo(() => costColumns(cost?.currency ?? ''), [cost?.currency]);
  const wRows = useMemo(
    () => weightRows(diff.weights, from, to, f, weightsKey),
    [diff, from, to, f, weightsKey],
  );
  const lRows = useMemo(() => lineRows(diff), [diff]);
  const cRows = useMemo(() => (cost ? costRows(cost, from, to) : []), [cost, from, to]);
  const box = (rows: number, max: number): CSSProperties => ({ height: gridHeight(rows, max) });
  return (
    <>
      {summary}
      <div className={styles.compareGrids}>
        <div className={styles.stack}>
          <div className={styles.gridBox} style={box(wRows.length, 5)}>
            <EditableTable<WeightRow>
              label={t(weightsKey, { from, to })}
              columns={wCols}
              rows={wRows}
              getRowId={(r) => r.id}
            />
          </div>
          {cost && (
            <div className={styles.gridBox} style={box(cRows.length, 4)}>
              <EditableTable<CostRow>
                label={t('compare.cost.title', { from, to })}
                columns={cCols}
                rows={cRows}
                getRowId={(r) => r.id}
              />
            </div>
          )}
        </div>
        {!showLines ? null : lRows.length > 0 ? (
          <div className={styles.gridBox} style={box(lRows.length, 8)}>
            <EditableTable<LineRow>
              label={t('rev.compare.changes', { from, to })}
              columns={lCols}
              rows={lRows}
              getRowId={(r) => r.id}
              rowTone={tone}
            />
          </div>
        ) : (
          <p className={styles.empty}>{t('rev.compare.noChanges')}</p>
        )}
      </div>
    </>
  );
}

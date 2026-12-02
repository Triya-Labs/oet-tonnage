// Jackets panel on the Elements tab (PRD §8.7, ADR-0086): the vessel's jackets in the shared EditableTable, between
// the element stack and the liquids panel, shown for a reactor or any vessel that has a jacket. Weights are the
// kernel's jacket lines (KERNEL §16.12, ADR-0085).
import {
  HEAD_TYPES,
  bodyLayout,
  type Equipment,
  type EquipmentResult,
  type ProjectDoc,
  type VesselJacket,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { newId, useProjectStore } from '../store/project';
import { jacketColumns, jacketDiagnostics, jacketLines, newJacket } from './jackets';
import styles from './LiquidsPanel.module.css';

const changeKey = (c: TableChange): string | undefined =>
  c.type === 'edit' ? `jackets:${c.rowId}:${c.columnId}` : undefined;

const NO_JACKETS: readonly VesselJacket[] = [];

export function JacketsPanel({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const update = useProjectStore((s) => s.updateEquipment);
  const body = equipment.body;
  const rows = body.kind === 'vessel' ? (body.jackets ?? NO_JACKETS) : NO_JACKETS;
  const lines = useMemo(() => jacketLines(result?.lines ?? []), [result]);
  const kernel = useMemo(() => jacketDiagnostics(result?.diagnostics ?? [], rows), [result, rows]);
  const columns = useMemo(
    () => jacketColumns({ unitSystem: doc.unitSystem, rounding: doc.settings.rounding, lines, kernel }),
    [doc.unitSystem, doc.settings.rounding, lines, kernel],
  );
  if (body.kind !== 'vessel') return null;

  const create = () => {
    const first = body.elements.find((e) => e.type !== 'skirt');
    const layout = bodyLayout(body, doc.settings);
    const top = layout.tangentLines.at(-1) ?? layout.max;
    return newJacket(newId(), {
      dishedBottom:
        first !== undefined &&
        first.type !== 'head-flat' &&
        (HEAD_TYPES as readonly string[]).includes(first.type),
      topTangentMm: top,
    });
  };

  return (
    <section
      className={styles.root}
      aria-label={t('template.reactor.jacket.title')}
      data-testid="jackets-panel"
    >
      <h2 className={styles.title}>{t('template.reactor.jacket.title')}</h2>
      <div className={styles.block}>
        <div className={styles.tableBox} style={{ minHeight: 96 }}>
          <EditableTable<VesselJacket>
            label={t('template.reactor.jacket.title')}
            columns={columns}
            rows={rows}
            getRowId={(r) => r.id}
            onChange={(next, change) => {
              const { jackets: _drop, ...rest } = body;
              update(
                equipment.id,
                { body: next.length > 0 ? { ...rest, jackets: next } : rest },
                changeKey(change),
              );
            }}
            createRow={create}
            duplicateRow={(r) => ({ ...r, id: newId() })}
            emptyHint={t('template.reactor.jacket.empty')}
          />
        </div>
        <p className={styles.hint}>{t('template.reactor.jacket.hint')}</p>
      </div>
    </section>
  );
}

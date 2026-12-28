// Settings tab (PRD §8.11, ADR-0033): equipment-level overrides of the project settings as four small tables.
// Each table shows what this equipment uses; only differences from the project are stored (settings.ts), and
// Ctrl+Delete on a row resets it to the project value. The kernel applies the overrides.
import { type Equipment, type MaterialForm, type ProjectDoc } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  allowanceColumns,
  allowanceRows,
  formDefaultColumns,
  formDefaultRows,
  nozzleRulesColumns,
  nozzleRulesRow,
  ruleMatrixColumns,
  ruleMatrixRows,
  setAllowanceRow,
  setFormDefault,
  setNozzleRules,
  setRuleRow,
  type AllowanceRow,
  type FormDefaultRow,
  type NozzleRulesRow,
  type RuleMatrixRow,
} from './settings';
import { effectivePlate, withMainMaterial } from './mainMaterial';
import styles from './SettingsTab.module.css';
import { specChoices } from '../library/available';

/** Tables of the data book that hold for every equipment of the project. */
const PROJECT_VALUES = [
  { table: 'rules.projection', label: 'settings.project.projection' },
  { table: 'rules.allowance', label: 'settings.project.allowance' },
  { table: 'rates.material', label: 'settings.project.cost' },
  { table: 'stress.sec2d-small', label: 'settings.project.stress' },
] as const;

/** Row ids a table action touched: the edited row, the pasted rows, or the deleted one. */
const touched = (c: TableChange): string[] =>
  c.type === 'edit' || c.type === 'delete' ? [c.rowId] : c.type === 'paste' ? c.rowIds : [];

const changeKey = (name: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `settings:${name}:${c.rowId}:${c.columnId}` : undefined;

/** Header (40 px) + dense rows (28 px) + the status line, so each table is as tall as its rows. */
const tableHeight = (rows: number, room: number) => 40 + rows * 28 + 36 + room;

function Section({
  id,
  title,
  hint,
  action,
  rows,
  room = 0,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  /** Beside the hint. */
  action?: React.ReactNode;
  rows: number;
  /** Extra height below the rows so a select's option list is not clipped by the table box. */
  room?: number;
  children: React.ReactNode;
}) {
  return (
    <section className={styles.section} aria-labelledby={`settings-${id}`}>
      <h2 id={`settings-${id}`} className={styles.heading}>
        {title}
      </h2>
      <p className={styles.hint}>
        {hint} {action}
      </p>
      <div className={styles.table} style={{ height: tableHeight(rows, room) }}>
        {children}
      </div>
    </section>
  );
}

export function SettingsTab({ doc, equipment }: { doc: ProjectDoc; equipment: Equipment }) {
  const edit = useProjectStore((s) => s.editEquipment);
  const openDataBook = useUiStore((s) => s.openDataBook);
  const env = useEvaluationStore((s) => s.env);
  const id = equipment.id;
  const settings = doc.settings;

  const specs = useMemo(() => {
    return specChoices(env, doc.scoped);
  }, [env, doc.scoped]);

  const formRows = useMemo(() => formDefaultRows(equipment), [equipment]);
  const formCols = useMemo(
    () => formDefaultColumns({ specs, project: settings.formDefaults }),
    [specs, settings.formDefaults],
  );
  const allowRows = useMemo(() => allowanceRows(equipment), [equipment]);
  const allowCols = useMemo(
    () => allowanceColumns({ project: settings.allowanceMatrix }),
    [settings.allowanceMatrix],
  );
  const ruleRows = useMemo(
    () => ruleMatrixRows(equipment, settings.ruleMatrix),
    [equipment, settings.ruleMatrix],
  );
  const ruleCols = useMemo(() => ruleMatrixColumns(), []);
  const nozzleRow = useMemo(() => nozzleRulesRow(equipment, settings), [equipment, settings]);
  const nozzleRows = useMemo(() => [nozzleRow], [nozzleRow]);
  const nozzleCols = useMemo(
    () => nozzleRulesColumns({ unitSystem: doc.unitSystem, rounding: settings.rounding, project: settings }),
    [doc.unitSystem, settings],
  );

  return (
    <div className={styles.root}>
      <p className={styles.intro}>{t('settings.intro')}</p>

      <Section
        id="forms"
        title={t('settings.label.forms')}
        hint={t('settings.hint.forms')}
        rows={formRows.length}
        room={120}
      >
        <EditableTable<FormDefaultRow>
          fixedRows
          label={t('settings.label.forms')}
          columns={formCols}
          rows={formRows}
          getRowId={(r) => r.id}
          onChange={(next, change) =>
            edit(
              id,
              (e) => {
                const out = touched(change).reduce((acc, rowId) => {
                  const row = change.type === 'delete' ? undefined : next.find((r) => r.id === rowId);
                  return setFormDefault(acc, rowId as MaterialForm, row?.specId);
                }, e);
                // The plate is the main material: flanges, pipe and bolting go with it (ADR-0117).
                return touched(change).includes('plate')
                  ? withMainMaterial(
                      out,
                      specs,
                      settings.formDefaults,
                      effectivePlate(e, settings.formDefaults),
                    )
                  : out;
              },
              changeKey('forms', change),
            )
          }
        />
      </Section>

      <Section
        id="allowance"
        title={t('settings.label.allowance')}
        hint={t('settings.hint.allowance')}
        action={
          <button type="button" className={styles.link} onClick={() => openDataBook('rules.allowance')}>
            {t('settings.projectAllowance')}
          </button>
        }
        rows={allowRows.length}
      >
        <EditableTable<AllowanceRow>
          fixedRows
          label={t('settings.label.allowance')}
          columns={allowCols}
          rows={allowRows}
          getRowId={(r) => r.id}
          onChange={(next, change) =>
            edit(
              id,
              (e) =>
                touched(change).reduce((acc, rowId) => {
                  const row = change.type === 'delete' ? undefined : next.find((r) => r.id === rowId);
                  return setAllowanceRow(acc, rowId as AllowanceRow['id'], row?.cells ?? {});
                }, e),
              changeKey('allowance', change),
            )
          }
        />
      </Section>

      <Section
        id="rules"
        title={t('settings.label.rules')}
        hint={t('settings.hint.rules')}
        rows={ruleRows.length}
      >
        <EditableTable<RuleMatrixRow>
          fixedRows
          label={t('settings.label.rules')}
          columns={ruleCols}
          rows={ruleRows}
          getRowId={(r) => r.id}
          onChange={(next, change) =>
            edit(
              id,
              (e) =>
                touched(change).reduce((acc, rowId) => {
                  const row = change.type === 'delete' ? undefined : next.find((r) => r.id === rowId);
                  return setRuleRow(
                    acc,
                    rowId as RuleMatrixRow['id'],
                    row?.overridden ? row.flags : undefined,
                  );
                }, e),
              changeKey('rules', change),
            )
          }
        />
      </Section>

      <Section
        id="nozzles"
        title={t('settings.label.nozzles')}
        hint={t('settings.hint.nozzles')}
        rows={1}
        room={120}
      >
        <EditableTable<NozzleRulesRow>
          fixedRows
          label={t('settings.label.nozzles')}
          columns={nozzleCols}
          rows={nozzleRows}
          getRowId={(r) => r.id}
          onChange={(next, change) =>
            edit(
              id,
              (e) =>
                change.type === 'delete'
                  ? setNozzleRules(e, { ...nozzleRow, cutout: 'project', padOverridden: false })
                  : next[0]
                    ? setNozzleRules(e, next[0])
                    : e,
              changeKey('nozzles', change),
            )
          }
        />
      </Section>

      <section className={styles.section} aria-labelledby="settings-project">
        <h2 id="settings-project" className={styles.heading}>
          {t('settings.label.project')}
        </h2>
        <p className={styles.hint}>{t('settings.hint.project')}</p>
        <div className={styles.links}>
          {PROJECT_VALUES.map(({ table, label }) => (
            <button key={table} type="button" className={styles.link} onClick={() => openDataBook(table)}>
              {t(label)}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

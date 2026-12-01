// Reports menu (PRD §19, M3 item 7): per-equipment PDF/XLSX/CSV and project summary, roll-up and MTO. The
// generators are a lazy chunk loaded on first use; they render the kernel's report models of the evaluated
// project and never compute (rules/web.md). Files are saved through a blob URL, so it works offline.
import { materialCatalogFromDataset } from '@oet/tonnage-core';
import { FileDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { t, type StringKey } from '../app/i18n';
import { APP_VERSION } from '../app/version';
import { loadEnvironment } from '../datasets/environment';
import { useEvaluationStore } from '../store/evaluation';
import { selectEquipment, useProjectStore } from '../store/project';
import type { ReportKind } from './generate';
import styles from './ReportsMenu.module.css';

const EQUIPMENT_ITEMS: { kind: ReportKind; label: StringKey }[] = [
  { kind: 'equipment-pdf', label: 'reports.equipmentPdf' },
  { kind: 'equipment-xlsx', label: 'reports.equipmentXlsx' },
  { kind: 'bom-csv', label: 'reports.bomCsv' },
];
const PROJECT_ITEMS: { kind: ReportKind; label: StringKey }[] = [
  { kind: 'project-pdf', label: 'reports.projectPdf' },
  { kind: 'project-xlsx', label: 'reports.projectXlsx' },
  { kind: 'project-mto-pdf', label: 'reports.mtoPdf' },
  { kind: 'project-mto-xlsx', label: 'reports.mtoXlsx' },
];

async function familyNames(): Promise<Record<string, string>> {
  const { env } = await loadEnvironment();
  if (!env.datasets) return {};
  const names: Record<string, string> = {};
  for (const f of materialCatalogFromDataset(env.datasets).catalog.families) names[f.id] = f.name;
  return names;
}

export function ReportsMenu() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ReportKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const result = useEvaluationStore((s) => s.result);
  const evaluated = useEvaluationStore((s) => s.evaluated);
  const equipment = useProjectStore(selectEquipment);
  const hasProject = useProjectStore((s) => s.history !== null);
  // The equipment must exist in the evaluated document, so the report matches the numbers on screen.
  const equipmentReady = !!equipment && !!evaluated?.equipment.some((e) => e.id === equipment.id);
  const ready = !!result && !!evaluated;

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
    first?.focus();
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  if (!hasProject) return null;

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const run = async (kind: ReportKind) => {
    if (!result || !evaluated) return;
    setBusy(kind);
    setError(null);
    try {
      const [gen, names] = await Promise.all([import('./generate'), familyNames()]);
      const file = await gen.generateReport(kind, {
        project: evaluated,
        result,
        ...(equipment ? { equipmentId: equipment.id } : {}),
        appVersion: APP_VERSION,
        generatedAt: new Date().toISOString(),
        familyNames: names,
      });
      gen.downloadReport(file);
      close();
    } catch (e) {
      setError(t('reports.failed', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? []),
    ];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      e.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') move(i + 1);
    else if (e.key === 'ArrowUp') move(i - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(items.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      close();
    }
  };

  const item = ({ kind, label }: { kind: ReportKind; label: StringKey }, enabled: boolean) => (
    <button
      key={kind}
      type="button"
      role="menuitem"
      className={styles.item}
      disabled={!enabled || busy !== null}
      aria-busy={busy === kind}
      data-kind={kind}
      onClick={() => void run(kind)}
    >
      <span>{t(label)}</span>
      {busy === kind && <span className={styles.busy}>{t('reports.preparing')}</span>}
    </button>
  );

  return (
    <div className={styles.wrap}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={!ready}
        title={ready ? t('reports.title') : t('reports.notReady')}
        onClick={() => setOpen(!open)}
      >
        <FileDown aria-hidden="true" />
        <span>{t('reports.button')}</span>
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t('reports.title')}
          className={styles.menu}
          onKeyDown={onKeyDown}
        >
          <div className={styles.group} role="presentation">
            <div className={styles.heading} role="presentation">
              {equipment ? t('reports.forEquipment', { tag: equipment.tag }) : t('reports.noEquipment')}
            </div>
            {EQUIPMENT_ITEMS.map((x) => item(x, equipmentReady))}
          </div>
          <div className={styles.group} role="presentation">
            <div className={styles.heading} role="presentation">
              {t('reports.forProject')}
            </div>
            {PROJECT_ITEMS.map((x) => item(x, true))}
          </div>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <p className={styles.note} role="presentation">
            {t('reports.note')}
          </p>
        </div>
      )}
    </div>
  );
}

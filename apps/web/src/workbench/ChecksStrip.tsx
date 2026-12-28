// The status strip's count of checks and the list behind it (PRD Q31, ADR-0120). Picking a line opens the tab
// where it is put right and highlights the row.
import type { Equipment, EquipmentResult } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { t } from '../app/i18n';
import { plural, tf } from '../components/table/text';
import { useChecksStore } from '../store/checks';
import type { EditorTab } from '../store/project';
import { useUiStore } from '../store/ui';
import { countChecks, equipmentChecks } from './checks';
import styles from './ChecksStrip.module.css';

export function ChecksStrip({
  equipment,
  result,
  activeTab,
  onOpen,
}: {
  equipment: Equipment;
  result: EquipmentResult;
  activeTab: EditorTab;
  onOpen: (tab: EditorTab) => void;
}) {
  const tables = useChecksStore((s) => s.tables);
  const settle = useChecksStore((s) => s.settle);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const openCatalogue = useUiStore((s) => s.openCatalogue);
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const checks = useMemo(
    () => equipmentChecks(equipment, result, Object.values(tables), activeTab),
    [equipment, result, tables, activeTab],
  );
  const n = countChecks(checks);
  const text = [
    plural(n.error, 'checks.errors.one', 'checks.errors.other'),
    plural(n.warning, 'checks.warnings.one', 'checks.warnings.other'),
    ...(n.open > 0 ? [tf('checks.open', { n: n.open })] : []),
  ].join(' · ');

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <div
      ref={box}
      className={styles.box}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <span role="status">
        <button
          ref={button}
          type="button"
          className={styles.button}
          data-level={n.error > 0 ? 'error' : n.warning > 0 ? 'warning' : undefined}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          title={t('checks.show')}
          onClick={() => setOpen((o) => !o)}
        >
          {text}
        </button>
      </span>
      {open && (
        <section id={id} className={styles.panel} aria-label={t('checks.title')}>
          {checks.length === 0 ? (
            <p className={styles.none}>{t('checks.none')}</p>
          ) : (
            <ul className={styles.list}>
              {checks.map((c) => (
                <li key={c.key} className={styles.item} data-level={c.level}>
                  <button
                    type="button"
                    className={styles.line}
                    onClick={() => {
                      setOpen(false);
                      button.current?.focus();
                      if (c.catalogue) return openCatalogue(true);
                      onOpen(c.tab);
                      setHovered(c.rowId);
                    }}
                  >
                    <span className={styles.level}>{t(`checks.level.${c.level}`)}</span>
                    <span className={styles.where}>
                      {c.row === undefined
                        ? t(`tab.${c.tab}`)
                        : tf('checks.where', { tab: t(`tab.${c.tab}`), row: c.row })}
                    </span>
                    <span className={styles.message}>{c.message}</span>
                  </button>
                  {c.accept && (
                    <button
                      type="button"
                      className={styles.accept}
                      onClick={() => {
                        settle(equipment.id, c.accept!.rowId, c.accept!.columnId);
                        // The line goes with this button; keep the focus in the strip.
                        button.current?.focus();
                      }}
                    >
                      {t('checks.accept')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

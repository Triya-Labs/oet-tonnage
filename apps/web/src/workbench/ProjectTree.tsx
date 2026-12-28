// Left pane (PRD §22): project → sub-category → equipment, each equipment with its fabrication total and a
// maturity badge. Totals come from the kernel's ProjectResult; until it is evaluated they show "—".
import type { Maturity } from '@oet/tonnage-core';
import { FolderTree, List, Plus } from 'lucide-react';
import { t } from '../app/i18n';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { formatSummaryMass } from './format';
import { NewProjectButton } from './NewProjectButton';
import styles from './ProjectTree.module.css';

export const TREE_ID = 'project-tree';

export function MaturityDot({ maturity }: { maturity: Maturity }) {
  return (
    <span
      className={styles.maturity}
      data-maturity={maturity}
      title={t(`maturity.${maturity}`)}
      aria-label={t(`maturity.${maturity}`)}
      role="img"
    />
  );
}

export function ProjectTree({ className }: { className?: string | undefined }) {
  const doc = useProjectStore(selectDoc);
  const selectedId = useProjectStore((s) => s.selectedEquipmentId);
  const select = useProjectStore((s) => s.selectEquipment);
  const openQuickStart = useUiStore((s) => s.openQuickStart);
  const listOpen = useUiStore((s) => s.listOpen);
  const setListOpen = useUiStore((s) => s.setListOpen);
  const result = useEvaluationStore((s) => (s.evaluated === doc ? s.result : null));
  const setTreeOpen = useUiStore((s) => s.setTreeOpen);

  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];

  return (
    <nav
      id={TREE_ID}
      className={`${styles.tree} ${className ?? ''}`}
      aria-label={t('tree.title')}
      data-ui="tree"
    >
      <div className={styles.header} title={t('tree.title')}>
        <FolderTree aria-hidden="true" />
        <h2 className={`label ${styles.title}`}>{t('tree.title')}</h2>
      </div>
      {!doc && (
        <div className={styles.content}>
          <p className={styles.empty}>{t('tree.empty')}</p>
          <div className={styles.emptyAction}>
            <NewProjectButton />
          </div>
        </div>
      )}
      {doc && (
        <div className={styles.content}>
          <button
            type="button"
            className={`${styles.item} ${styles.list}`}
            aria-current={listOpen ? 'page' : undefined}
            onClick={() => setListOpen(true)}
          >
            <List aria-hidden="true" />
            {t('list.open')}
          </button>
          {groups.map((g) => {
            const items = doc.equipment.filter((e) => e.subCategoryId === g.id);
            const headingId = `tree-group-${g.id}`;
            return (
              <section key={g.id} className={styles.group} aria-labelledby={headingId}>
                <div className={styles.groupHeader}>
                  <h3 id={headingId} className={`label ${styles.groupName}`}>
                    {g.name}
                  </h3>
                  <span className={`mono ${styles.count}`} aria-hidden="true">
                    {items.length}
                  </span>
                  <button
                    type="button"
                    className={styles.add}
                    title={t('tree.addEquipmentTitle', { group: g.name })}
                    aria-label={t('tree.addEquipmentTitle', { group: g.name })}
                    onClick={() => {
                      openQuickStart(g.id);
                    }}
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </div>
                {items.length === 0 ? (
                  <p className={styles.groupEmpty}>{t('tree.groupEmpty')}</p>
                ) : (
                  <ul className={styles.items}>
                    {items.map((e) => {
                      const fab = formatSummaryMass(
                        equipmentResult(result, e.id)?.weights.fabrication?.total,
                        doc.unitSystem,
                        doc.settings.rounding,
                      );
                      return (
                        <li key={e.id}>
                          <button
                            type="button"
                            className={styles.item}
                            aria-current={e.id === selectedId && !listOpen ? 'true' : undefined}
                            onClick={() => {
                              select(e.id);
                              setListOpen(false);
                              setTreeOpen(false);
                            }}
                          >
                            <MaturityDot maturity={e.maturity} />
                            <span className={`mono ${styles.tag}`}>{e.tag}</span>
                            <span className={`num ${styles.weight}`} title={t('tree.fabricationTitle')}>
                              {fab.text} {fab.unit}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </nav>
  );
}

// Entry to the part editor from a tab that uses parts (Attachments): "New part" and "Edit part…" (ADR-0050).
// The harness starts at the open equipment's shell (bodyBindings), so a new part is tried on this vessel.
import { bodyBindings, type Equipment, type Part, type PartLayer } from '@oet/tonnage-core';
import { useId } from 'react';
import { t } from '../app/i18n';
import { useEvaluationStore } from '../store/evaluation';
import { usePartEditorStore } from './editorStore';
import styles from './PartEditor.module.css';

interface Offered {
  part: Part;
  layer: PartLayer;
}

const NO_PARTS: readonly Part[] = [];

export function PartsToolbar({
  equipment,
  projectParts,
}: {
  equipment: Equipment;
  projectParts: readonly Part[];
}) {
  const env = useEvaluationStore((s) => s.env);
  const open = usePartEditorStore((s) => s.open);
  const selectId = useId();
  const offered: Offered[] = [
    ...projectParts.map((part) => ({ part, layer: 'project' as const })),
    ...(env?.parts?.library ?? NO_PARTS).map((part) => ({ part, layer: 'library' as const })),
    ...(env?.parts?.builtin ?? NO_PARTS).map((part) => ({ part, layer: 'builtin' as const })),
  ];
  const takenIds = offered.map((o) => o.part.id);
  const bindings = bodyBindings(equipment.body);
  return (
    <div className={styles.toolbar}>
      <button
        type="button"
        className={styles.toolbarButton}
        title={t('parts.editor.openDescription')}
        onClick={() => open({ takenIds, bindings })}
      >
        {t('parts.editor.open')}
      </button>
      <label htmlFor={selectId} className="visually-hidden">
        {t('parts.editor.edit')}
      </label>
      <select
        id={selectId}
        value=""
        title={t('parts.editor.editDescription')}
        onChange={(e) => {
          const o = offered[Number(e.target.value)];
          if (o) open({ part: o.part, layer: o.layer, takenIds, bindings });
        }}
      >
        <option value="">{t('parts.editor.edit')}</option>
        {offered.map((o, i) => (
          <option key={`${o.layer}:${o.part.id}@${o.part.version}`} value={i}>
            {o.part.name} · v{o.part.version} · {t(`parts.layer.${o.layer}`)}
          </option>
        ))}
      </select>
    </div>
  );
}

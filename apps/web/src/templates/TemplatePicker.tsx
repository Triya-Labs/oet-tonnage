// The template picker at the top of the new-equipment dialog (ADR-0058, ADR-0064, ADR-0081): one radio per
// registered template. Every form renders it, so choosing another template swaps the form and keeps the dialog.
import { useId } from 'react';
import { t } from '../app/i18n';
import styles from '../builders/QuickStartDialog.module.css';
import { TEMPLATES, type TemplateDef } from './registry';

export function TemplatePicker({
  value,
  onChange,
  templates = TEMPLATES,
}: {
  value: string;
  onChange: (id: string) => void;
  templates?: readonly TemplateDef[];
}) {
  const name = useId();
  return (
    <div className={styles.kind} role="radiogroup" aria-label={t('quickstart.kind')}>
      <div className={styles.templates}>
        {templates.map((tpl) => (
          <label key={tpl.id}>
            <input
              type="radio"
              name={name}
              value={tpl.id}
              checked={value === tpl.id}
              onChange={() => onChange(tpl.id)}
            />
            {t(tpl.labelKey)}
          </label>
        ))}
      </div>
    </div>
  );
}

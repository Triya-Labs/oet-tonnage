// "Revisions" button in the equipment header (PRD §17, ADR-0033): shows how many revisions are issued and opens the
// revisions dialog for the equipment. Focus returns to the button when the dialog closes.
import { History } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { RevisionsDialog } from './RevisionsDialog';
import styles from './Revisions.module.css';

export function RevisionsButton({ equipmentId }: { equipmentId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const count = useProjectStore(
    (s) => s.history?.present.snapshots.filter((x) => x.equipmentId === equipmentId).length ?? 0,
  );
  const close = useCallback(() => {
    setOpen(false);
    ref.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={styles.trigger}
        title={t('rev.buttonTitle')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <History aria-hidden="true" />
        <span>{t('rev.button')}</span>
        {count > 0 && <span className={styles.count}>{t('rev.count', { n: count })}</span>}
      </button>
      {open && <RevisionsDialog key={equipmentId} equipmentId={equipmentId} onClose={close} />}
    </>
  );
}

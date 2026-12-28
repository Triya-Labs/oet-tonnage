// Where rows copied in Excel are put when the user does not paste into the table itself (ADR-0140, 0141).
import { useState } from 'react';
import { t } from '../../app/i18n';
import { Dialog } from '../../package/Dialog';
import dialogStyles from '../../package/Dialog.module.css';
import tableStyles from './EditableTable.module.css';
import { dataLines } from './paste';
import styles from './PasteBox.module.css';

interface Props {
  title: string;
  /** Which columns the table can read. */
  reads: string;
  onClose: () => void;
  onNext: (text: string) => void;
}

export function PasteBox({ title, reads, onClose, onNext }: Props) {
  const [text, setText] = useState('');
  const lines = dataLines(
    text.split(/\r?\n/).map((l) => [l]),
    false,
  ).length;
  return (
    <Dialog
      title={title}
      onClose={onClose}
      size="wide"
      footer={
        <>
          <button type="button" className={tableStyles.button} onClick={onClose}>
            {t('paste.cancel')}
          </button>
          <button
            type="button"
            className={`${tableStyles.button} ${tableStyles.primary}`}
            disabled={lines === 0}
            onClick={() => onNext(text)}
          >
            {t('paste.boxNext')}
          </button>
        </>
      }
    >
      <p>{t('paste.boxHelp')}</p>
      <label className={dialogStyles.field}>
        <span>{t('paste.box')}</span>
        <textarea
          className={styles.box}
          value={text}
          rows={12}
          wrap="off"
          spellCheck={false}
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p className={dialogStyles.hint}>{reads}</p>
    </Dialog>
  );
}

// Project notices above the editor (PRD §21): the non-nagging export reminder, a linked file that needs
// permission again or failed to write, and the multi-tab warning. Nothing shows when all is well.
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { EXPORT_REMINDER_DAYS, projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { useTabsStore } from '../store/tabs';
import { usePackageDialogs } from './dialogs';
import styles from './Notices.module.css';

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function Notices({ className }: { className?: string | undefined }) {
  const hasProject = useProjectStore((s) => s.history !== null);
  const reminderDue = useProjectFilesStore((s) => s.reminderDue);
  const linkStatus = useProjectFilesStore((s) => s.linkStatus);
  const linkError = useProjectFilesStore((s) => s.linkError);
  const fileName = useProjectFilesStore((s) => s.record?.link?.fileName ?? '');
  const othersOpen = useTabsStore((s) => s.othersOpen);
  const savedElsewhereAt = useTabsStore((s) => s.savedElsewhereAt);
  const clearSavedElsewhere = useTabsStore((s) => s.clearSavedElsewhere);
  const openDialog = usePackageDialogs((s) => s.openDialog);

  const notices: { key: string; tone: 'info' | 'warning'; text: string; actions: React.ReactNode }[] = [];
  if (hasProject && savedElsewhereAt) {
    notices.push({
      key: 'saved-elsewhere',
      tone: 'warning',
      text: t('notice.savedElsewhere', { time: timeOf(savedElsewhereAt) }),
      actions: (
        <>
          <button
            type="button"
            className={styles.primary}
            onClick={() => {
              clearSavedElsewhere();
              void projectFiles()?.reloadProject();
            }}
          >
            {t('notice.reload')}
          </button>
          <button type="button" className={styles.secondary} onClick={clearSavedElsewhere}>
            {t('notice.dismiss')}
          </button>
        </>
      ),
    });
  } else if (hasProject && othersOpen > 0) {
    notices.push({ key: 'other-tab', tone: 'warning', text: t('notice.otherTab'), actions: null });
  }
  if (hasProject && linkStatus === 'needs-permission') {
    notices.push({
      key: 'link-permission',
      tone: 'info',
      text: t('notice.linkPermission', { file: fileName }),
      actions: (
        <button type="button" className={styles.primary} onClick={() => void projectFiles()?.reconnect()}>
          {t('notice.linkAllow')}
        </button>
      ),
    });
  }
  if (hasProject && linkStatus === 'error') {
    notices.push({
      key: 'link-error',
      tone: 'warning',
      text: t('notice.linkError', { file: fileName, reason: linkError ?? '' }),
      actions: (
        <button type="button" className={styles.secondary} onClick={() => void projectFiles()?.reconnect()}>
          {t('notice.linkAllow')}
        </button>
      ),
    });
  }
  if (hasProject && reminderDue) {
    notices.push({
      key: 'reminder',
      tone: 'info',
      text: t('notice.reminder', { days: EXPORT_REMINDER_DAYS }),
      actions: (
        <>
          <button type="button" className={styles.primary} onClick={() => openDialog('export')}>
            {t('notice.reminderExport')}
          </button>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void projectFiles()?.dismissReminder()}
          >
            {t('notice.dismiss')}
          </button>
        </>
      ),
    });
  }

  return (
    <section className={`${styles.notices} ${className ?? ''}`} aria-label={t('notice.region')}>
      {notices.map((n) => (
        <div
          key={n.key}
          className={styles.notice}
          data-tone={n.tone}
          data-testid={`notice-${n.key}`}
          role="status"
        >
          <span className={styles.text}>{n.text}</span>
          {n.actions && <span className={styles.actions}>{n.actions}</span>}
        </div>
      ))}
    </section>
  );
}

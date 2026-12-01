// Service-worker registration and the "new version available" banner. Updates never force a reload
// mid-edit (PRD §21): the user chooses when. Imported only by main.tsx.
import { useRegisterSW } from 'virtual:pwa-register/react';
import { t } from './i18n';
import styles from './UpdateBanner.module.css';

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh && !offlineReady) return null;
  return (
    <div className={styles.banner} role="status">
      <span>{needRefresh ? t('update.available') : t('update.offlineReady')}</span>
      {needRefresh ? (
        <>
          <button className={styles.primary} type="button" onClick={() => void updateServiceWorker(true)}>
            {t('update.reload')}
          </button>
          <button className={styles.secondary} type="button" onClick={() => setNeedRefresh(false)}>
            {t('update.later')}
          </button>
        </>
      ) : (
        <button className={styles.secondary} type="button" onClick={() => setOfflineReady(false)}>
          {t('update.dismiss')}
        </button>
      )}
    </div>
  );
}

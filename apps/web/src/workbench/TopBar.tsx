import { Moon, PanelRight, Sun } from 'lucide-react';
import { t } from '../app/i18n';
import { useSystemPrefersDark } from '../app/useApplyTheme';
import { resolveTheme, useUiStore } from '../store/ui';
import { IconButton } from './IconButton';
import styles from './TopBar.module.css';

const HOME_URL = 'https://openengtools.com';
const ISSUES_URL = 'https://github.com/shubhs650/oet-tonnage/issues/new/choose';

export function TopBar({ className }: { className?: string | undefined }) {
  const systemDark = useSystemPrefersDark();
  const theme = useUiStore((s) => resolveTheme(s.theme, systemDark));
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const livePanelOpen = useUiStore((s) => s.livePanelOpen);
  const setLivePanelOpen = useUiStore((s) => s.setLivePanelOpen);

  return (
    <header className={`${styles.bar} ${className ?? ''}`}>
      <div className={styles.brand}>
        <img src="/favicon.svg" alt="" width={22} height={22} />
        <span className={styles.name}>{t('app.name')}</span>
      </div>
      <span className={styles.sep} aria-hidden="true" />
      <span className={styles.project}>{t('topbar.noProject')}</span>
      <div className={styles.spacer} />
      <nav className={styles.links} aria-label={t('topbar.links')}>
        <a href={HOME_URL} target="_blank" rel="noopener noreferrer" title={t('topbar.homeTitle')}>
          {t('topbar.home')}
        </a>
        <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer" title={t('topbar.issueTitle')}>
          {t('topbar.issue')}
        </a>
      </nav>
      <IconButton
        label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
        onClick={() => toggleTheme(systemDark)}
        data-testid="theme-toggle"
      >
        {theme === 'dark' ? <Sun /> : <Moon />}
      </IconButton>
      <IconButton
        className={styles.liveToggle}
        label={livePanelOpen ? t('live.toggleClose') : t('live.toggleOpen')}
        aria-expanded={livePanelOpen}
        aria-controls="live-panel"
        onClick={() => setLivePanelOpen(!livePanelOpen)}
      >
        <PanelRight />
      </IconButton>
    </header>
  );
}

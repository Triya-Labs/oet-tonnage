import {
  CircleHelp,
  FolderOpen,
  BookOpen,
  Library,
  Moon,
  PanelLeft,
  PanelRight,
  Redo2,
  Settings,
  Sun,
  Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { t } from '../app/i18n';
import { useSystemPrefersDark } from '../app/useApplyTheme';
import { selectDoc, useProjectStore } from '../store/project';
import { useSessionStore } from '../store/session';
import { ReportsMenu } from '../reports/ReportsMenu';
import { resolveTheme, useUiStore } from '../store/ui';
import { PackageMenu } from '../package/PackageMenu';
import { useOpenHelp } from '../help/useOpenHelp';
import { IconButton } from './IconButton';
import styles from './TopBar.module.css';

const HOME_URL = 'https://openengtools.com';
const ISSUES_URL = 'https://github.com/shubhs650/oet-tonnage/issues/new/choose';

/** Project name, edited in place; an empty name is not committed (names are labels). */
function ProjectName() {
  const name = useProjectStore((s) => selectDoc(s)?.name);
  const rename = useProjectStore((s) => s.renameProject);
  const [draft, setDraft] = useState(name ?? '');
  // Follow the store when another project opens or undo/redo changes the name (state adjusted during
  // render, not in an effect).
  const [shown, setShown] = useState(name);
  if (shown !== name) {
    setShown(name);
    setDraft(name ?? '');
  }
  if (name === undefined) return <span className={styles.project}>{t('topbar.noProject')}</span>;
  return (
    <input
      className={styles.projectName}
      aria-label={t('project.name')}
      title={t('project.name')}
      value={draft}
      size={Math.max(8, Math.min(40, draft.length + 1))}
      onChange={(e) => {
        setDraft(e.target.value);
        rename(e.target.value);
      }}
      onBlur={() => setDraft(name)}
    />
  );
}

/** Per-project display units (ADR-0096): a two-button group; storage is SI whichever is chosen. */
function UnitToggle() {
  const unitSystem = useProjectStore((s) => selectDoc(s)?.unitSystem);
  const setUnitSystem = useProjectStore((s) => s.setUnitSystem);
  if (unitSystem === undefined) return null;
  return (
    <div className={styles.units} role="group" aria-label={t('topbar.units')} title={t('topbar.unitsHint')}>
      {(['metric', 'imperial'] as const).map((u) => (
        <button
          key={u}
          type="button"
          className={styles.unit}
          aria-pressed={unitSystem === u}
          onClick={() => setUnitSystem(u)}
        >
          {t(u === 'metric' ? 'topbar.unitsMetric' : 'topbar.unitsImperial')}
        </button>
      ))}
    </div>
  );
}

function SaveStatus() {
  const status = useSessionStore((s) => s.saveStatus);
  const error = useSessionStore((s) => s.saveError);
  const open = useProjectStore((s) => s.history !== null);
  if (!open && status !== 'unavailable') return null;
  const text = status === 'error' ? t('save.error', { reason: error ?? '' }) : t(`save.${status}`);
  return (
    <span className={styles.save} data-status={status} role="status" title={text}>
      {text}
    </span>
  );
}

export function TopBar({ className }: { className?: string | undefined }) {
  const systemDark = useSystemPrefersDark();
  const theme = useUiStore((s) => resolveTheme(s.theme, systemDark));
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const livePanelOpen = useUiStore((s) => s.livePanelOpen);
  const setLivePanelOpen = useUiStore((s) => s.setLivePanelOpen);
  const treeOpen = useUiStore((s) => s.treeOpen);
  const setTreeOpen = useUiStore((s) => s.setTreeOpen);
  const hasProject = useProjectStore((s) => s.history !== null);
  const listOpen = useUiStore((s) => s.listOpen);
  const homeOpen = useUiStore((s) => s.homeOpen);
  const setHomeOpen = useUiStore((s) => s.setHomeOpen);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const setLibraryOpen = useUiStore((s) => s.setLibraryOpen);
  const openDataBook = useUiStore((s) => s.openDataBook);
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const openHelp = useOpenHelp();

  return (
    <header className={`${styles.bar} ${className ?? ''}`} data-ui="topbar">
      <IconButton
        className={styles.railToggle}
        label={treeOpen ? t('tree.hide') : t('tree.show')}
        aria-expanded={treeOpen}
        aria-controls="project-tree"
        onClick={() => setTreeOpen(!treeOpen)}
      >
        <PanelLeft />
      </IconButton>
      <div className={styles.brand}>
        <img src="/favicon.svg" alt="" width={22} height={22} />
        <span className={styles.name}>{t('app.name')}</span>
      </div>
      <IconButton
        label={t('topbar.projects')}
        aria-pressed={homeOpen || !hasProject}
        onClick={() => setHomeOpen(!homeOpen)}
        data-testid="home-toggle"
      >
        <FolderOpen />
      </IconButton>
      <span className={styles.sep} aria-hidden="true" />
      <ProjectName />
      {hasProject && (
        <div className={styles.history}>
          <IconButton label={t('history.undo')} disabled={!canUndo} onClick={undo}>
            <Undo2 />
          </IconButton>
          <IconButton label={t('history.redo')} disabled={!canRedo} onClick={redo}>
            <Redo2 />
          </IconButton>
        </div>
      )}
      <UnitToggle />
      <SaveStatus />
      <div className={styles.spacer} />
      <PackageMenu />
      <ReportsMenu />
      <nav className={styles.links} aria-label={t('topbar.links')}>
        <a href={HOME_URL} target="_blank" rel="noopener noreferrer" title={t('topbar.homeTitle')}>
          {t('topbar.home')}
        </a>
        <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer" title={t('topbar.issueTitle')}>
          {t('topbar.issue')}
        </a>
      </nav>
      <IconButton label={t('help.openTitle')} onClick={openHelp} data-testid="help-open">
        <CircleHelp />
      </IconButton>
      <button
        type="button"
        className={styles.dataBook}
        onClick={() => openDataBook()}
        data-testid="data-book-open"
      >
        <BookOpen aria-hidden="true" />
        {t('dataBook.open')}
      </button>
      <IconButton label={t('topbar.library')} onClick={() => setLibraryOpen(true)} data-testid="library-open">
        <Library />
      </IconButton>
      <IconButton label={t('topbar.settings')} onClick={() => setSettingsOpen(true)} data-tour="settings">
        <Settings />
      </IconButton>
      <IconButton
        label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
        onClick={() => toggleTheme(systemDark)}
        data-testid="theme-toggle"
      >
        {theme === 'dark' ? <Sun /> : <Moon />}
      </IconButton>
      {!(hasProject && listOpen && !homeOpen) && (
        <IconButton
          className={styles.liveToggle}
          label={livePanelOpen ? t('live.toggleClose') : t('live.toggleOpen')}
          aria-expanded={livePanelOpen}
          aria-controls="live-panel"
          onClick={() => setLivePanelOpen(!livePanelOpen)}
        >
          <PanelRight />
        </IconButton>
      )}
    </header>
  );
}

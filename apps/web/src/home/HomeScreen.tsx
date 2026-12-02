// Home (PRD §22): project list with search and recents, new project, import package, links. Shown in the
// editor's place when no project is open, or on demand from the top bar. Reads stored projects through the
// session (./store/session.ts); it never computes a weight.
import { FileBox, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { t } from '../app/i18n';
import type { ProjectSummary } from '../store/db';
import { selectDoc, useProjectStore } from '../store/project';
import {
  deleteStoredProject,
  listStoredProjects,
  openStoredProjectById,
  useSessionStore,
} from '../store/session';
import { useUiStore } from '../store/ui';
import { useHelpStore } from '../help/store';
import { NewProjectButton } from '../workbench/NewProjectButton';
import { ImportPackageButton } from '../package/ImportPackageButton';
import { openSampleProject, takeTour } from '../sample/openSample';
import { age, filterProjects, recentProjects } from './projects';
import styles from './HomeScreen.module.css';

export const HOME_URL = 'https://openengtools.com';
export const ISSUES_URL = 'https://github.com/shubhs650/oet-tonnage/issues/new/choose';

const countText = (n: number) => (n === 1 ? t('home.equipment.one') : t('home.equipment.other', { n }));

function ProjectRow({
  project,
  isOpen,
  now,
  onOpen,
  onDeleted,
}: {
  project: ProjectSummary;
  isOpen: boolean;
  /** Clock the list was loaded at, ms. */
  now: number;
  onOpen: (p: ProjectSummary) => void;
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className={styles.row} data-open={isOpen ? 'true' : undefined}>
      <button
        type="button"
        className={styles.rowMain}
        aria-label={t('home.open', { name: project.name })}
        onClick={() => onOpen(project)}
      >
        <FileBox aria-hidden="true" />
        <span className={styles.rowName}>{project.name}</span>
        {isOpen && <span className={styles.badge}>{t('home.openNow')}</span>}
        <span className={styles.rowMeta}>{countText(project.equipmentCount)}</span>
        <span className={styles.rowMeta}>{age(project.updatedAt, now)}</span>
      </button>
      {confirming ? (
        <span
          className={styles.confirm}
          role="group"
          aria-label={t('home.deleteConfirm', { name: project.name })}
        >
          <span className={styles.confirmText}>{t('home.deleteConfirm', { name: project.name })}</span>
          <button
            type="button"
            className={styles.danger}
            onClick={() => {
              void deleteStoredProject(project.id).then(onDeleted);
            }}
          >
            {t('home.deleteYes')}
          </button>
          <button type="button" className={styles.plain} onClick={() => setConfirming(false)}>
            {t('home.deleteNo')}
          </button>
        </span>
      ) : (
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('home.delete', { name: project.name })}
          title={t('home.delete', { name: project.name })}
          onClick={() => setConfirming(true)}
        >
          <Trash2 aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

export function HomeScreen({ className }: { className?: string | undefined }) {
  const openDoc = useProjectStore(selectDoc);
  const lastSavedAt = useSessionStore((s) => s.lastSavedAt);
  const loadError = useSessionStore((s) => s.loadError);
  const saveStatus = useSessionStore((s) => s.saveStatus);
  const boot = useSessionStore((s) => s.boot);
  const setHomeOpen = useUiStore((s) => s.setHomeOpen);
  const openHelp = useHelpStore((s) => s.openHelp);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [query, setQuery] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void listStoredProjects().then((list) => {
      setProjects(list);
      setLoadedAt(Date.now());
    });
  }, []);
  // The list follows saves (a new project or a rename shows up) and the session becoming ready.
  useEffect(refresh, [refresh, lastSavedAt, boot, openDoc?.id]);

  const open = async (p: ProjectSummary) => {
    setOpenError(null);
    if (openDoc?.id === p.id) {
      setHomeOpen(false);
      return;
    }
    const r = await openStoredProjectById(p.id);
    if (r.ok) setHomeOpen(false);
    else setOpenError(r.message);
  };

  const filtered = projects ? filterProjects(projects, query) : [];
  const searching = query.trim() !== '';
  const recents = searching ? [] : recentProjects(filtered);
  const rest = searching ? filtered : filtered.slice(recents.length);

  const renderList = (list: ProjectSummary[], label: string) => (
    <section className={styles.section} aria-label={label}>
      <h2 className={styles.heading}>{label}</h2>
      <ul className={styles.list}>
        {list.map((p) => (
          <ProjectRow
            key={p.id}
            project={p}
            isOpen={openDoc?.id === p.id}
            now={loadedAt}
            onOpen={(x) => void open(x)}
            onDeleted={refresh}
          />
        ))}
      </ul>
    </section>
  );

  return (
    <main className={`${styles.home} ${className ?? ''}`} aria-label={t('home.main')}>
      <div className={styles.inner}>
        <div className={styles.header}>
          <h1 className={styles.title}>{t('home.title')}</h1>
          <p className={styles.tagline}>{t('home.tagline')}</p>
          <div className={styles.actions}>
            <NewProjectButton />
            <ImportPackageButton />
            <button
              type="button"
              className={styles.secondary}
              title={t('home.sampleTitle')}
              onClick={() => void openSampleProject()}
            >
              {t('home.sample')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              title={t('home.tourTitle')}
              onClick={() => void takeTour()}
            >
              {t('home.tour')}
            </button>
          </div>
        </div>

        {saveStatus === 'unavailable' && (
          <p className={styles.warning} role="alert">
            {t('home.storageOff')}
          </p>
        )}
        {loadError && (
          <p className={styles.warning} role="alert">
            {loadError}
          </p>
        )}
        {openError && (
          <p className={styles.warning} role="alert">
            {t('home.openFailed', { reason: openError })}
          </p>
        )}

        <div className={styles.search}>
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label={t('home.search')}
            placeholder={t('home.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {projects === null ? (
          <p className={styles.muted}>{t('home.loading')}</p>
        ) : projects.length === 0 ? (
          <p className={styles.muted}>
            {t('home.none')} {t('home.firstRun')}
          </p>
        ) : filtered.length === 0 ? (
          <p className={styles.muted}>{t('home.noMatch', { query: query.trim() })}</p>
        ) : (
          <>
            {recents.length > 0 && renderList(recents, t('home.recent'))}
            {rest.length > 0 && renderList(rest, searching ? t('home.results') : t('home.all'))}
          </>
        )}

        <nav className={styles.links} aria-label={t('home.links')}>
          <button
            type="button"
            className={styles.linkButton}
            title={t('help.openTitle')}
            onClick={() => openHelp()}
          >
            {t('help.open')}
          </button>
          <a href={HOME_URL} target="_blank" rel="noopener noreferrer">
            {t('home.site')}
          </a>
          <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
            {t('home.issue')}
          </a>
        </nav>
      </div>
    </main>
  );
}

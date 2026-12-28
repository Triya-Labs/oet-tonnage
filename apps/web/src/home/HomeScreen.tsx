// Home (PRD §22): project list with search and recents, new project, import package, links. Shown in the
// editor's place when no project is open, or on demand from the top bar. Reads stored projects through the
// session (./store/session.ts); it never computes a weight.
import { Search, Trash2 } from 'lucide-react';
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
export const ISSUES_URL = 'https://github.com/Triya-Labs/oet-tonnage/issues/new/choose';

const countText = (n: number) => (n === 1 ? t('home.equipment.one') : t('home.equipment.other', { n }));

function ProjectRow({
  project,
  no,
  isOpen,
  now,
  onOpen,
  onDeleted,
}: {
  project: ProjectSummary;
  /** Position in the register, from 1. */
  no: number;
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
        // The name starts with the action and then carries the row's text as it shows, in order and with the same
        // spacing and punctuation (WCAG 2.5.3 label in name: the visible text must be a substring of the name).
        aria-label={[
          t('home.open', { name: project.name }),
          isOpen ? t('home.openNow') : '',
          countText(project.equipmentCount),
          age(project.updatedAt, now),
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => onOpen(project)}
      >
        {/* The register number is drawn as generated content: it is decoration, not part of the label (WCAG 2.5.3). */}
        <span className={styles.rowNo} aria-hidden="true" data-no={String(no).padStart(2, '0')} />
        <span className={styles.rowTitle}>
          <span className={styles.rowName}>{project.name}</span>{' '}
          {isOpen && <span className={styles.badge}>{t('home.openNow')}</span>}
        </span>{' '}
        <span className={styles.rowMeta}>{countText(project.equipmentCount)}</span>{' '}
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
  const setListOpen = useUiStore((s) => s.setListOpen);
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
    if (r.ok) setListOpen(true);
    else setOpenError(r.message);
  };

  const filtered = projects ? filterProjects(projects, query) : [];
  const searching = query.trim() !== '';
  const recents = searching ? [] : recentProjects(filtered);
  const rest = searching ? filtered : filtered.slice(recents.length);

  const renderList = (list: ProjectSummary[], label: string, first: number) => (
    <section className={styles.section} aria-label={label}>
      <h2 className={styles.heading}>{label}</h2>
      <div className={styles.head} aria-hidden="true">
        <span>{t('home.col.no')}</span>
        <span>{t('home.col.project')}</span>
        <span className={styles.headRight}>{t('home.col.equipment')}</span>
        <span className={styles.headRight}>{t('home.col.revised')}</span>
      </div>
      <ul className={styles.list}>
        {list.map((p, i) => (
          <ProjectRow
            key={p.id}
            project={p}
            no={first + i}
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
          <div className={styles.titleBlock} data-ui="title-block">
            <div className={`${styles.cell} ${styles.cellTitle}`}>
              <span className="label">{t('home.register')}</span>
              <h1 className={styles.title}>{t('home.title')}</h1>
            </div>
            <div className={`${styles.cell} ${styles.cellGrow}`}>
              <span className="label">{t('home.stored')}</span>
              <p className={styles.tagline}>{t('home.tagline')}</p>
            </div>
            <div className={styles.cell}>
              <span className="label">{t('home.projects')}</span>
              <span className={`${styles.count} mono`}>
                {projects === null ? '—' : String(projects.length).padStart(2, '0')}
              </span>
            </div>
          </div>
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
          <p className={styles.note}>
            {t('home.none')} {t('home.firstRun')}
          </p>
        ) : filtered.length === 0 ? (
          <p className={styles.muted}>{t('home.noMatch', { query: query.trim() })}</p>
        ) : (
          <>
            {recents.length > 0 && renderList(recents, t('home.recent'), 1)}
            {rest.length > 0 &&
              renderList(rest, searching ? t('home.results') : t('home.all'), recents.length + 1)}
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

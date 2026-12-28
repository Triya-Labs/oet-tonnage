// Universal settings behind the gear icon (PRD §21–22): theme, default unit system, profile, datasets, the user
// library (ADR-0049) and the danger zone. Nothing here is project data except through the profile, which reports and packages read.
import { useId, useState } from 'react';
import { t } from '../app/i18n';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { usePackageDialogs } from '../package/dialogs';
import { useEvaluationStore } from '../store/evaluation';
import { selectDoc, useProjectStore } from '../store/project';
import { downloadLibrary } from '../library/file';
import { library, useLibraryStore } from '../store/library';
import { usePacksStore } from '../store/packs';
import { projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { eraseAllData } from '../store/session';
import {
  UI_STORAGE_KEY,
  useUiStore,
  STYLES,
  type DefaultUnitSystem,
  type ThemePreference,
} from '../store/ui';
import { RESET_LIBRARY_PHRASE, WIPE_PHRASE, confirmationMatches } from './danger';
import { summariseDatasets } from './datasetList';
import { profileFromForm, profileToForm, type ProfileForm } from './profile';
import { appReloader } from './reloader';
import styles from './SettingsDialog.module.css';

function Appearance() {
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const style = useUiStore((s) => s.style);
  const setStyle = useUiStore((s) => s.setStyle);
  const units = useUiStore((s) => s.defaultUnitSystem);
  const setUnits = useUiStore((s) => s.setDefaultUnitSystem);
  const styleId = useId();
  const themeId = useId();
  const unitsId = useId();
  return (
    <section className={styles.section} aria-labelledby="settings-appearance">
      <h3 id="settings-appearance" className={styles.heading}>
        {t('settings.appearance')}
      </h3>
      <fieldset className={styles.styles}>
        <legend className={dialog.legend}>{t('settings.style')}</legend>
        <div className={styles.styleGrid}>
          {STYLES.map((v) => (
            <div key={v} className={styles.styleOption} data-style-option={v}>
              <input
                type="radio"
                id={`${styleId}-${v}`}
                name={styleId}
                value={v}
                checked={style === v}
                onChange={() => setStyle(v)}
                aria-describedby={`${styleId}-${v}-desc`}
              />
              <label htmlFor={`${styleId}-${v}`}>{t(`settings.style.${v}`)}</label>
              <p id={`${styleId}-${v}-desc`}>{t(`settings.styleDesc.${v}`)}</p>
            </div>
          ))}
        </div>
        <p className={dialog.hint}>{t('settings.styleHint')}</p>
      </fieldset>
      <div className={dialog.row}>
        <label className={dialog.field} htmlFor={themeId}>
          {t('settings.theme')}
          <select id={themeId} value={theme} onChange={(e) => setTheme(e.target.value as ThemePreference)}>
            {(['light', 'dark', 'system'] as const).map((v) => (
              <option key={v} value={v}>
                {t(`settings.theme.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={dialog.field} htmlFor={unitsId}>
          {t('settings.units')}
          <select id={unitsId} value={units} onChange={(e) => setUnits(e.target.value as DefaultUnitSystem)}>
            {(['metric', 'imperial'] as const).map((v) => (
              <option key={v} value={v}>
                {t(`settings.units.${v}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={dialog.hint}>{t('settings.unitsHint')}</p>
    </section>
  );
}

function Profile() {
  const profile = useProjectFilesStore((s) => s.profile);
  const [form, setForm] = useState<ProfileForm>(() => profileToForm(profile));
  // The stored profile loads after start-up: show it unless the user has begun typing.
  const [shown, setShown] = useState(profile);
  if (shown !== profile) {
    setShown(profile);
    setForm(profileToForm(profile));
  }
  const [status, setStatus] = useState<'idle' | 'saved' | 'needName'>('idle');
  const field = (key: keyof ProfileForm, label: string) => (
    <label className={dialog.field}>
      {label}
      <input
        type="text"
        value={form[key]}
        onChange={(e) => {
          setForm({ ...form, [key]: e.target.value });
          setStatus('idle');
        }}
      />
    </label>
  );
  const save = async () => {
    const next = profileFromForm(form);
    if (!next) {
      setStatus('needName');
      return;
    }
    await projectFiles()?.saveProfile(next);
    setStatus('saved');
  };
  return (
    <section className={styles.section} aria-labelledby="settings-profile">
      <h3 id="settings-profile" className={styles.heading}>
        {t('settings.profile')}
      </h3>
      <p className={dialog.hint}>{t('settings.profileHint')}</p>
      <div className={dialog.row}>
        {field('name', t('settings.profile.name'))}
        {field('initials', t('settings.profile.initials'))}
        {field('company', t('settings.profile.company'))}
        {field('role', t('settings.profile.role'))}
        {field('contact', t('settings.profile.contact'))}
      </div>
      <div className={styles.inline}>
        <button type="button" className={styles.secondary} onClick={() => void save()}>
          {t('settings.profile.save')}
        </button>
        <span role="status" className={dialog.hint}>
          {status === 'saved'
            ? t('settings.profile.saved')
            : status === 'needName'
              ? t('settings.profile.needName')
              : ''}
        </span>
      </div>
    </section>
  );
}

function Datasets() {
  const index = useEvaluationStore((s) => s.env?.datasets);
  const rows = summariseDatasets(index);
  return (
    <section className={styles.section} aria-labelledby="settings-datasets">
      <h3 id="settings-datasets" className={styles.heading}>
        {t('settings.datasets')}
      </h3>
      <p className={dialog.hint}>{t('settings.datasetsHint')}</p>
      {rows.length === 0 ? (
        <p className={dialog.hint}>{t('settings.datasets.loading')}</p>
      ) : (
        <div
          className={styles.tableWrap}
          tabIndex={0}
          role="region"
          aria-label={t('settings.datasets.table')}
        >
          <table className={styles.table} data-testid="settings-datasets">
            <thead>
              <tr>
                <th scope="col">{t('settings.datasets.name')}</th>
                <th scope="col">{t('settings.datasets.version')}</th>
                <th scope="col">{t('settings.datasets.kind')}</th>
                <th scope="col" className={styles.num}>
                  {t('settings.datasets.rows')}
                </th>
                <th scope="col">{t('settings.datasets.source')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.name}>
                  <th scope="row">{d.name}</th>
                  <td>{d.version}</td>
                  <td>{d.kind}</td>
                  <td className={styles.num}>{d.rows}</td>
                  <td className={styles.source} title={d.source}>
                    {d.source}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LibrarySection() {
  const setLibraryOpen = useUiStore((s) => s.setLibraryOpen);
  const parts = useLibraryStore((s) => s.parts.length);
  const specs = useLibraryStore((s) => s.specs.length);
  const overrides = useLibraryStore((s) => s.overrides.length);
  return (
    <section className={styles.section} aria-labelledby="settings-library">
      <h3 id="settings-library" className={styles.heading}>
        {t('settings.library')}
      </h3>
      <p className={dialog.hint}>{t('settings.libraryHint')}</p>
      <div className={styles.inline}>
        <button type="button" className={styles.secondary} onClick={() => setLibraryOpen(true)}>
          {t('settings.library.open')}
        </button>
        <span className={dialog.hint} data-testid="settings-library-counts">
          {t('library.counts', { parts, specs, overrides })}
        </span>
      </div>
    </section>
  );
}

function PacksSection() {
  const setPacksOpen = useUiStore((s) => s.setPacksOpen);
  const count = usePacksStore((s) => s.installed.length);
  return (
    <section className={styles.section} aria-labelledby="settings-packs">
      <h3 id="settings-packs" className={styles.heading}>
        {t('settings.packs')}
      </h3>
      <p className={dialog.hint}>{t('settings.packsHint')}</p>
      <div className={styles.inline}>
        <button type="button" className={styles.secondary} onClick={() => setPacksOpen(true)}>
          {t('settings.packs.open')}
        </button>
        <span className={dialog.hint} data-testid="settings-packs-counts">
          {t('settings.packs.counts', { count })}
        </span>
      </div>
    </section>
  );
}

/** Danger zone "reset library" (PRD §21): typed confirmation and an export prompt first. */
function ResetLibrary() {
  const empty = useLibraryStore(
    (s) =>
      s.parts.length + s.specs.length + s.overrides.length + s.sizes.length + (s.starting?.length ?? 0) === 0,
  );
  const [armed, setArmed] = useState(false);
  const [exported, setExported] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = exported && confirmationMatches(typed, RESET_LIBRARY_PHRASE) && !busy;
  const disarm = () => {
    setArmed(false);
    setExported(false);
    setTyped('');
  };
  const reset = async () => {
    setBusy(true);
    setError(null);
    try {
      await library()?.reset();
      disarm();
    } catch (e) {
      setError(t('settings.danger.failed', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className={styles.dangerRow}>
        <div>
          <strong>{t('settings.danger.resetLibrary')}</strong>
          <p className={dialog.hint}>
            {empty ? t('settings.danger.resetLibraryEmpty') : t('settings.danger.resetLibraryNow')}
          </p>
        </div>
        {!armed && (
          <button type="button" className={styles.secondary} disabled={empty} onClick={() => setArmed(true)}>
            {t('settings.danger.resetLibrary')}
          </button>
        )}
      </div>
      {armed && (
        <div className={styles.wipe} data-testid="reset-library">
          <button type="button" className={styles.secondary} onClick={() => downloadLibrary()}>
            {t('settings.danger.exportLibraryFirst')}
          </button>
          <label className={dialog.choice}>
            <input type="checkbox" checked={exported} onChange={(e) => setExported(e.target.checked)} />
            <span>{t('settings.danger.libraryExported')}</span>
          </label>
          <label className={dialog.field}>
            {t('settings.danger.typePhrase', { phrase: RESET_LIBRARY_PHRASE })}
            <input
              type="text"
              value={typed}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className={dialog.hint}>
              {error}
            </p>
          )}
          <div className={styles.inline}>
            <button
              type="button"
              className={styles.dangerButton}
              disabled={!ready}
              onClick={() => void reset()}
            >
              {t('settings.danger.resetLibraryConfirm')}
            </button>
            <button type="button" className={styles.secondary} onClick={disarm}>
              {t('settings.danger.cancel')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function DangerZone({ onClose }: { onClose: () => void }) {
  const hasProject = useProjectStore((s) => selectDoc(s) !== null);
  const openPackageDialog = usePackageDialogs((s) => s.openDialog);
  const [armed, setArmed] = useState(false);
  const [exported, setExported] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = exported && confirmationMatches(typed, WIPE_PHRASE) && !busy;

  const wipe = async () => {
    setBusy(true);
    try {
      await eraseAllData();
      try {
        localStorage.removeItem(UI_STORAGE_KEY);
      } catch {
        // storage blocked: nothing stored there to remove
      }
      appReloader.reload();
    } catch (e) {
      setError(t('settings.danger.failed', { reason: e instanceof Error ? e.message : String(e) }));
      setBusy(false);
    }
  };

  return (
    <section className={`${styles.section} ${styles.danger}`} aria-labelledby="settings-danger">
      <h3 id="settings-danger" className={styles.heading}>
        {t('settings.danger')}
      </h3>
      <div className={styles.dangerRow}>
        <div>
          <strong>{t('settings.danger.resetDatasets')}</strong>
          <p className={dialog.hint}>{t('settings.danger.resetDatasetsHint')}</p>
        </div>
        <button type="button" className={styles.secondary} disabled>
          {t('settings.danger.resetDatasets')}
        </button>
      </div>
      <ResetLibrary />
      <div className={styles.dangerRow}>
        <div>
          <strong>{t('settings.danger.wipe')}</strong>
          <p className={dialog.hint}>{t('settings.danger.wipeHint')}</p>
        </div>
        {!armed && (
          <button type="button" className={styles.dangerButton} onClick={() => setArmed(true)}>
            {t('settings.danger.start')}
          </button>
        )}
      </div>
      {armed && (
        <div className={styles.wipe}>
          {hasProject && (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                onClose();
                openPackageDialog('export');
              }}
            >
              {t('settings.danger.exportFirst')}
            </button>
          )}
          <label className={dialog.choice}>
            <input type="checkbox" checked={exported} onChange={(e) => setExported(e.target.checked)} />
            <span>{t('settings.danger.exported')}</span>
          </label>
          <label className={dialog.field}>
            {t('settings.danger.typePhrase', { phrase: WIPE_PHRASE })}
            <input
              type="text"
              value={typed}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className={dialog.hint}>
              {error}
            </p>
          )}
          <div className={styles.inline}>
            <button
              type="button"
              className={styles.dangerButton}
              disabled={!ready}
              onClick={() => void wipe()}
            >
              {t('settings.danger.confirm')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setArmed(false);
                setExported(false);
                setTyped('');
              }}
            >
              {t('settings.danger.cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function SettingsDialog() {
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const close = () => setSettingsOpen(false);
  return (
    <Dialog
      title={t('settings.title')}
      onClose={close}
      testId="settings-dialog"
      footer={
        <button type="button" className={styles.primary} onClick={close}>
          {t('settings.close')}
        </button>
      }
    >
      <Appearance />
      <Profile />
      <Datasets />
      <LibrarySection />
      <PacksSection />
      <DangerZone onClose={close} />
    </Dialog>
  );
}

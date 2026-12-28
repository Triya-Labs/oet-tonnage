// Universal settings behind the gear icon (PRD §21–22): theme, default unit system, profile, the user's own data
// (ADR-0049, ADR-0144) and the danger zone. Nothing here is project data except through the profile, which reports and packages read.
import { useId, useState } from 'react';
import { t } from '../app/i18n';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { usePackageDialogs } from '../package/dialogs';
import { selectDoc, useProjectStore } from '../store/project';
import { downloadLibrary } from '../library/file';
import { library, useLibraryStore } from '../store/library';
import { projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { eraseAllData } from '../store/session';
import {
  UI_STORAGE_KEY,
  useUiStore,
  STYLES,
  type DefaultUnitSystem,
  type ThemePreference,
} from '../store/ui';
import { MY_DATA_PHRASE, WIPE_PHRASE, confirmationMatches } from './danger';
import { MyData } from './MyData';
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

/** Deletes what is kept for all projects (PRD §21): typed confirmation, and saving it to a file is offered first. */
function DeleteMyData() {
  const empty = useLibraryStore(
    (s) =>
      s.parts.length + s.specs.length + s.overrides.length + s.sizes.length + (s.starting?.length ?? 0) === 0,
  );
  const [armed, setArmed] = useState(false);
  const [exported, setExported] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = exported && confirmationMatches(typed, MY_DATA_PHRASE) && !busy;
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
          <strong>{t('settings.danger.myData')}</strong>
          <p className={dialog.hint}>
            {empty ? t('settings.danger.myDataEmpty') : t('settings.danger.myDataHint')}
          </p>
        </div>
        {!armed && (
          <button type="button" className={styles.secondary} disabled={empty} onClick={() => setArmed(true)}>
            {t('settings.danger.myData')}
          </button>
        )}
      </div>
      {armed && (
        <div className={styles.wipe} data-testid="delete-my-data">
          <button type="button" className={styles.secondary} onClick={() => downloadLibrary()}>
            {t('settings.danger.saveFirst')}
          </button>
          <label className={dialog.choice}>
            <input type="checkbox" checked={exported} onChange={(e) => setExported(e.target.checked)} />
            <span>{t('settings.danger.saved')}</span>
          </label>
          <label className={dialog.field}>
            {t('settings.danger.typePhrase', { phrase: MY_DATA_PHRASE })}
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
              {t('settings.danger.myData')}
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
      <DeleteMyData />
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
      <MyData />
      <DangerZone onClose={close} />
    </Dialog>
  );
}

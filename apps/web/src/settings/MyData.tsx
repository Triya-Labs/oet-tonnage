// Settings → My data (M9 step 7, ADR-0144): what the user keeps for all projects, as one thing: how much there is, the way
// to the data book where it is changed, and the file it is saved to and read from. A company standard file of the first
// release is read here too and is listed only when there is one.
import { useRef, useState } from 'react';
import { t } from '../app/i18n';
import { downloadLibrary, importLibraryText } from '../library/file';
import dialog from '../package/Dialog.module.css';
import {
  isLibraryFile,
  readPackFiles,
  repinPack,
  setPackUse,
  standardRows,
  type PickedFile,
  type StandardRow,
} from '../packs/model';
import { useLibraryStore } from '../store/library';
import { packService, usePacksStore } from '../store/packs';
import { selectDoc, useProjectStore } from '../store/project';
import { otherStoredProjects } from '../store/session';
import { useUiStore } from '../store/ui';
import styles from './SettingsDialog.module.css';

type Notice = { text: string; error?: true };

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

const count = (key: 'parts' | 'values' | 'tables' | 'grades', n: number) =>
  t(n === 1 ? `myData.${key}.one` : `myData.${key}.other`, { count: n });

/** "3 parts, 12 changed values" for what there is; a part counts once however often it was saved. */
function useAmount(): string | undefined {
  const { parts, specs, overrides, sizes, starting = [] } = useLibraryStore();
  const tables = sizes.length + starting.reduce((n, s) => n + Object.keys(s).length, 0);
  const list = [
    [count('parts', new Set(parts.map((p) => p.id)).size), parts.length],
    [
      count(
        'values',
        overrides.reduce((n, o) => n + Object.keys(o.values).length, 0),
      ),
      overrides.length,
    ],
    [count('tables', tables), tables],
    [count('grades', specs.length), specs.length],
  ].flatMap(([text, n]) => (n ? [text] : []));
  return list.length > 0 ? list.join(', ') : undefined;
}

export function MyData() {
  const openDataBook = useUiStore((s) => s.openDataBook);
  const doc = useProjectStore(selectDoc);
  const edit = useProjectStore((s) => s.edit);
  const amount = useAmount();
  const libraryState = useLibraryStore((s) => s.status);
  const libraryProblems = useLibraryStore((s) => s.problems.length);
  const installed = usePacksStore((s) => s.installed);
  const packProblems = usePacksStore((s) => s.problems.length);
  const [notice, setNotice] = useState<Notice>();
  const fileRef = useRef<HTMLInputElement>(null);
  const standards = standardRows(installed, doc?.scoped.packs);
  const unread = libraryProblems + packProblems;

  const use = (row: StandardRow, on: boolean) => {
    edit((d) => ({
      ...d,
      scoped: {
        ...d.scoped,
        packs:
          on && row.pack
            ? setPackUse(d.scoped.packs, row.pack, true)
            : d.scoped.packs.filter((r) => r.packId !== row.id),
      },
    }));
  };

  const readStandard = async (files: readonly PickedFile[]): Promise<Notice> => {
    const read = readPackFiles(files);
    if (!read.ok) return { text: t('myData.notRead', { reason: read.message }), error: true };
    const { pack } = read;
    const plan = await packService()!.install(pack, files.map((f) => f.name).join(', '));
    const now = selectDoc(useProjectStore.getState());
    if (now) {
      const used = now.scoped.packs.some((r) => r.packId === pack.id);
      const refs = used ? repinPack(now.scoped.packs, pack) : setPackUse(now.scoped.packs, pack, true);
      if (refs) edit((d) => ({ ...d, scoped: { ...d.scoped, packs: refs } }));
    }
    const what = plan.kind === 'replace' ? 'replaced' : now ? 'used' : plan.kind === 'same' ? 'same' : 'read';
    return { text: t(`myData.standard.${what}`, { name: pack.name }) };
  };

  const readFiles = async (list: FileList) => {
    setNotice(undefined);
    try {
      const files = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
      if (files.some((f) => /\.xlsx$/i.test(f.name)))
        return setNotice({ text: t('myData.isExcel'), error: true });
      if (files.some((f) => /\.zip$/i.test(f.name)))
        return setNotice({ text: t('myData.isProject'), error: true });
      const own = files.find((f) => isLibraryFile(f.text));
      if (!own) return setNotice(await readStandard(files));
      const r = await importLibraryText(own.text);
      if (!r.ok) return setNotice({ text: t('myData.notRead', { reason: r.message }), error: true });
      setNotice({
        text: [
          t('myData.read', { ...r.report }),
          r.problems.length > 0 && t('myData.skipped', { list: r.problems.join('; ') }),
        ]
          .filter(Boolean)
          .join(' '),
        ...(r.problems.length > 0 && { error: true as const }),
      });
    } catch (e) {
      setNotice({ text: t('myData.notRead', { reason: reasonOf(e) }), error: true });
    }
  };

  const removeStandard = async (row: StandardRow) => {
    setNotice(undefined);
    try {
      const names = (await otherStoredProjects())
        .filter((d) => {
          const refs = (d['scoped'] as { packs?: { packId?: string }[] } | undefined)?.packs;
          return refs?.some((r) => r.packId === row.id);
        })
        .map((d) => String(d['name']));
      if (row.used && doc) names.unshift(doc.name);
      if (names.length > 0)
        return setNotice({ text: t('myData.standard.stillUsed', { list: names.join(', ') }), error: true });
      await packService()!.remove([row.id]);
      setNotice({ text: t('myData.standard.removed', { name: row.name }) });
    } catch (e) {
      setNotice({ text: t('myData.failed', { reason: reasonOf(e) }), error: true });
    }
  };

  return (
    <section className={styles.section} aria-labelledby="settings-my-data" data-testid="my-data">
      <h3 id="settings-my-data" className={styles.heading}>
        {t('myData.title')}
      </h3>
      <p className={dialog.hint}>{t('myData.hint')}</p>
      <p data-testid="my-data-amount" className={styles.amount}>
        {libraryState === 'unavailable' ? t('dataBook.unavailable') : (amount ?? t('myData.none'))}
      </p>
      <div className={styles.inline}>
        <button type="button" className={styles.secondary} onClick={() => openDataBook()}>
          {t('myData.open')}
        </button>
        <button
          type="button"
          className={styles.secondary}
          disabled={!amount}
          onClick={() => downloadLibrary()}
        >
          {t('myData.save')}
        </button>
        <button type="button" className={styles.secondary} onClick={() => fileRef.current?.click()}>
          {t('myData.readFile')}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".json,.csv,application/json,text/csv"
          data-testid="my-data-input"
          onChange={(e) => {
            const list = e.target.files;
            if (list && list.length > 0) void readFiles(list).finally(() => (e.target.value = ''));
          }}
        />
      </div>
      <p className={dialog.hint}>{t('myData.share')}</p>
      {notice && (
        <p role={notice.error ? 'alert' : 'status'} data-testid="my-data-notice" className={dialog.hint}>
          {notice.text}
        </p>
      )}
      {unread > 0 && (
        <p role="alert" className={dialog.hint}>
          {t('myData.unread', { count: unread })}
        </p>
      )}
      {standards.length > 0 && (
        <>
          <h4 className={styles.subheading}>{t('myData.standards')}</h4>
          <ul className={styles.standards} data-testid="standards">
            {standards.map((row) => (
              <li key={row.id}>
                <span>
                  <strong>{row.name}</strong>
                  {!row.pack && <span className={dialog.hint}> {t('myData.standard.missing')}</span>}
                </span>
                {doc && (
                  <label className={dialog.choice}>
                    <input
                      type="checkbox"
                      checked={row.used}
                      disabled={!row.used && !row.pack}
                      aria-label={t('myData.standard.useOf', { name: row.name })}
                      onChange={(e) => use(row, e.target.checked)}
                    />
                    <span>{t('myData.standard.use')}</span>
                  </label>
                )}
                {row.pack && (
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-label={t('myData.standard.removeOf', { name: row.name })}
                    onClick={() => void removeStandard(row)}
                  >
                    {t('myData.standard.remove')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

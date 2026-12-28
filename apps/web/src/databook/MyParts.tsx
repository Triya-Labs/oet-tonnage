// "My parts" in the data book (M9 step 7, ADR-0144): the parts an engineer built or read from a file, for this project
// or for all of them, with what can be done to each. Building and changing one is the custom part sheet's job. Material
// grades that came with a file are listed under them. Nothing here computes a weight.
import type { MaterialSpec, Part, ProjectDoc } from '@oet/tonnage-core';
import { useMemo, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { needsKept, savedForAll, usedOn, withoutPart } from '../customparts/project';
import { keepForAll, useCustomPartStore } from '../customparts/store';
import { partIdentity, sameSpec, specIdentity } from '../library/model';
import dialog from '../package/Dialog.module.css';
import { library, useLibraryStore } from '../store/library';
import { selectDoc, selectEquipment, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import styles from './DataBook.module.css';
import type { BookScope } from './layers';
import { needsGrade, partsOf, projectsNeeding } from './ownParts';

const NO_PARTS: readonly Part[] = [];
const NO_SPECS: readonly MaterialSpec[] = [];

export function MyParts({ scope }: { scope: BookScope }) {
  const doc = useProjectStore(selectDoc);
  const current = useProjectStore(selectEquipment);
  const edit = useProjectStore((s) => s.edit);
  const undo = useProjectStore((s) => s.undo);
  const kept = useLibraryStore((s) => s.parts ?? NO_PARTS);
  const keptSpecs = useLibraryStore((s) => s.specs ?? NO_SPECS);
  const closeBook = useUiStore((s) => s.closeDataBook);
  const [notice, setNotice] = useState<{ text: string; undo?: true; error?: true }>();
  const [asking, setAsking] = useState<string>();
  const parts = useMemo(() => partsOf(scope, doc, kept), [scope, doc, kept]);
  const specs = scope === 'project' ? (doc?.scoped.specs ?? NO_SPECS) : keptSpecs;

  const failed = (e: unknown) =>
    setNotice({
      text: t('dataBook.failed', { reason: e instanceof Error ? e.message : String(e) }),
      error: true,
    });
  const stillUsed = (list: readonly string[]) =>
    setNotice({ text: t('dataBook.parts.stillUsed', { list: list.join(', ') }), error: true });
  const run = (job: () => Promise<void>) => {
    setAsking(undefined);
    setNotice(undefined);
    job().catch(failed);
  };

  const open = (part: Part) => {
    const on = doc && (usedOn(doc, part)[0] ?? current ?? doc.equipment[0]);
    if (!on) return;
    closeBook();
    useCustomPartStore.getState().show(part, on.id);
  };
  const deletePart = (part: Part) =>
    run(async () => {
      if (scope === 'project') {
        const on = usedOn(doc!, part);
        if (on.length > 0) return stillUsed(on.map((e) => e.tag));
        edit((d) => withoutPart(d, part));
      } else {
        const names = await projectsNeeding(doc, (d) => needsKept(d, part.id));
        if (names.length > 0) return stillUsed(names);
        await library()!.remove(
          kept
            .filter((p) => p.id === part.id)
            .map((p) => ({ kind: 'part' as const, identity: partIdentity(p) })),
        );
      }
      setNotice({
        text: t('dataBook.parts.deleted', { name: part.name }),
        ...(scope === 'project' && { undo: true as const }),
      });
    });
  const deleteSpec = (spec: MaterialSpec) =>
    run(async () => {
      const without = (d: ProjectDoc): ProjectDoc => ({
        ...d,
        scoped: { ...d.scoped, specs: d.scoped.specs.filter((s) => s.id !== spec.id) },
      });
      if (scope === 'project') {
        if (!keptSpecs.some((s) => s.id === spec.id) && needsGrade(without(doc!), spec.id))
          return stillUsed([doc!.name]);
        edit(without);
      } else {
        const names = await projectsNeeding(doc, (d) => needsGrade(d, spec.id));
        if (names.length > 0) return stillUsed(names);
        await library()!.remove([{ kind: 'spec', identity: specIdentity(spec) }]);
      }
      setNotice({
        text: t('dataBook.parts.deleted', { name: spec.name }),
        ...(scope === 'project' && { undo: true as const }),
      });
    });

  const remove = (key: string, name: string, act: () => void) =>
    asking === key ? (
      <>
        <button type="button" className={dialog.primary} onClick={act}>
          {t('dataBook.parts.deleteYes')}
        </button>
        <button type="button" className={dialog.secondary} onClick={() => setAsking(undefined)}>
          {t('dataBook.no')}
        </button>
      </>
    ) : (
      <button
        type="button"
        className={dialog.secondary}
        aria-label={t('dataBook.parts.deleteOf', { name })}
        onClick={() => {
          setNotice(undefined);
          setAsking(key);
        }}
      >
        {t('dataBook.parts.delete')}
      </button>
    );
  const forAll = (name: string, job: () => Promise<unknown>) => (
    <button
      type="button"
      className={dialog.secondary}
      aria-label={t('dataBook.parts.useAllOf', { name })}
      onClick={() =>
        run(async () => {
          await job();
          setNotice({ text: t('dataBook.parts.sharedDone', { name }) });
        })
      }
    >
      {t('dataBook.parts.useAll')}
    </button>
  );

  return (
    <section className={styles.view} aria-label={t('dataBook.parts.title')} data-testid="my-parts">
      <div className={styles.about}>
        <h3 className={styles.tableTitle}>{t('dataBook.parts.title')}</h3>
        <p className={styles.source}>{t(`dataBook.parts.intro.${scope}`)}</p>
      </div>
      {notice && (
        <p className={styles.notice} role="status" data-error={notice.error}>
          {notice.text}
          {notice.undo && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                undo();
                setNotice(undefined);
              }}
            >
              {t('dataBook.undo')}
            </button>
          )}
        </p>
      )}
      <div className={styles.partsWrap}>
        {parts.length === 0 ? (
          <p className={styles.source}>{t(`dataBook.parts.none.${scope}`)}</p>
        ) : (
          <table className={styles.parts}>
            <thead>
              <tr>
                <th scope="col">{t('dataBook.parts.name')}</th>
                <th scope="col">{t('dataBook.parts.counts')}</th>
                {doc && <th scope="col">{t('dataBook.parts.usedOn')}</th>}
                <th scope="col">
                  <span className="visually-hidden">{t('dataBook.parts.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {parts.map((part) => (
                <tr key={partIdentity(part)}>
                  <th scope="row">{part.name}</th>
                  <td>{t(`customPart.cat.${part.category}` as StringKey)}</td>
                  {doc && (
                    <td>
                      {usedOn(doc, part)
                        .map((e) => e.tag)
                        .join(', ') || t('dataBook.parts.notUsed')}
                    </td>
                  )}
                  <td>
                    <span className={styles.barActions}>
                      {doc && doc.equipment.length > 0 && (
                        <button
                          type="button"
                          className={dialog.secondary}
                          aria-label={t('dataBook.parts.openOf', { name: part.name })}
                          onClick={() => open(part)}
                        >
                          {t('dataBook.parts.open')}
                        </button>
                      )}
                      {scope === 'project' &&
                        savedForAll(part, kept) !== 'yes' &&
                        forAll(part.name, () => keepForAll(part))}
                      {remove(partIdentity(part), part.name, () => deletePart(part))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {specs.length > 0 && (
          <table className={styles.parts} data-testid="my-grades">
            <caption>{t('dataBook.parts.grades')}</caption>
            <tbody>
              {specs.map((spec) => (
                <tr key={spec.id}>
                  <th scope="row">{spec.name}</th>
                  <td>{t(`dataBook.form.${spec.form}` as StringKey)}</td>
                  <td>
                    <span className={styles.barActions}>
                      {scope === 'project' &&
                        !keptSpecs.some((s) => sameSpec(s, spec)) &&
                        forAll(spec.name, () => library()!.saveSpec({ ...spec, scope: 'library' }))}
                      {remove(`grade:${spec.id}`, spec.name, () => deleteSpec(spec))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

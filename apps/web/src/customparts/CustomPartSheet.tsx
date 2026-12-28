// The custom part sheet (M9 step 4, ADR-0132): build a part from standard shapes the way a weight sheet is filled in.
// Shapes on the left, one line per piece in the middle, the picture and the place of the part on the right. The part is
// in the project from the first piece; every weight is the kernel's (`evaluatePart`).
import type { Part } from '@oet/tonnage-core';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { SectionList } from '../components/SectionList';
import { specChoices, tablesInUse } from '../library/available';
import dialog from '../package/Dialog.module.css';
import { effectivePlate } from '../builders/mainMaterial';
import { useEvaluationStore } from '../store/evaluation';
import { useLibraryStore } from '../store/library';
import { selectDoc, useProjectStore } from '../store/project';
import { Sheet, type BoxHandle, type SheetContext } from './context';
import styles from './CustomPart.module.css';
import { EXAMPLES, withExample } from './examples';
import { materialChange, oddSections, startSection } from './lists';
import { AllPieces, PiecePicture } from './PiecePicture';
import { PieceRow } from './PieceRow';
import { countUses, findPart, newerInner, rowAt, savedForAll, usedOn } from './project';
import { ShapePicker } from './ShapePicker';
import {
  addPart,
  addPiece,
  innerIds,
  massText,
  namedSizes,
  problemOf,
  rowsOf,
  setPiece,
  startPiece,
  unitsOf,
  withNewer,
} from './sheet';
import { SizesTable } from './SizesTable';
import { useCustomPartStore, type OpenPart } from './store';
import { useEvaluation } from './useEvaluation';
import { UseSettings } from './UseSettings';

const NONE: readonly Part[] = [];

export default function CustomPartSheet() {
  const open = useCustomPartStore((s) => s.open);
  const close = useCustomPartStore((s) => s.close);
  const doc = useProjectStore(selectDoc);
  const env = useEvaluationStore((s) => s.env);
  const kept = env?.parts?.library ?? NONE;
  const part = open && doc ? findPart(doc, kept, open) : undefined;
  // Undo can take back the part itself; there is nothing to show then.
  const gone = open !== null && doc !== null && env !== null && !part;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  if (!open || !doc || !env || !part) return null;
  return <Filled key={open.id} open={open} part={part} />;
}

function Filled({ open, part }: { open: OpenPart; part: Part }) {
  const { close, edit, makeCopy, saveForAll } = useCustomPartStore.getState();
  const doc = useProjectStore(selectDoc)!;
  const env = useEvaluationStore((s) => s.env)!;
  const library = useLibraryStore((s) => s.parts);
  const libraryReady = useLibraryStore((s) => s.status === 'ready');
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const titleId = useId();
  const listId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState<string>();
  const [message, setMessage] = useState<string>();
  /** Piece just added: its first box gets the cursor. */
  const fresh = useRef<string>(undefined);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    return () => {
      if (typeof d.close === 'function' && d.open) d.close();
      opener?.focus();
    };
  }, []);

  const equipment = doc.equipment.find((e) => e.id === open.equipmentId) ?? doc.equipment[0]!;
  const units = unitsOf(part);
  const datasets = tablesInUse(env, doc.scoped.datasetOverrides);
  const specs = useMemo(() => specChoices(env, doc.scoped), [env, doc.scoped]);
  const use = rowAt(doc, open.spot);
  const materialSpecId = use?.instance.materialSpecId;

  const { bindings, evaluation, results } = useEvaluation(part, equipment, materialSpecId, doc, env);
  const names = namedSizes(part, bindings, equipment.body.kind === 'tank');

  // ── boxes ──
  const boxes = useRef(new Map<HTMLInputElement, BoxHandle>());
  const active = useRef<HTMLInputElement>(null);
  const register = useCallback((el: HTMLInputElement, handle: BoxHandle | undefined) => {
    if (handle) boxes.current.set(el, handle);
    else boxes.current.delete(el);
  }, []);
  /** Boxes in reading order, by the line they are on. */
  const grid = () => {
    const lines = new Map<Element, HTMLInputElement[]>();
    for (const el of ref.current?.querySelectorAll<HTMLInputElement>('input[data-box]') ?? []) {
      const line = el.closest('[data-row]');
      if (!line) continue;
      const list = lines.get(line) ?? [];
      list.push(el);
      lines.set(line, list);
    }
    return [...lines.values()];
  };
  const place = (lines: HTMLInputElement[][], el: HTMLInputElement) => {
    const row = lines.findIndex((l) => l.includes(el));
    return { row, col: row < 0 ? -1 : lines[row]!.indexOf(el) };
  };
  const go = (el: HTMLInputElement | undefined) => {
    el?.focus();
    el?.select();
  };
  const move = (el: HTMLInputElement, down: number) => {
    const lines = grid();
    const { row, col } = place(lines, el);
    if (row < 0) return;
    if (down === 0) return go(lines[row]![col + 1] ?? lines[row + 1]?.[0]);
    const line = lines[row + down];
    if (line) go(line[Math.min(col, line.length - 1)]);
  };
  const pasteBlock = (el: HTMLInputElement, text: string) => {
    const lines = grid();
    const { row, col } = place(lines, el);
    text.split(/\r?\n/).forEach((line, i) =>
      line.split('\t').forEach((cell, j) => {
        const target = row < 0 ? undefined : lines[row + i]?.[col + j];
        if (target && cell.trim() !== '') boxes.current.get(target)?.paste(cell);
      }),
    );
  };
  const insert = (label: string) => {
    const el = active.current && boxes.current.has(active.current) ? active.current : undefined;
    // A steel section or a quantity of the part on the vessel takes no formula; the text then says so itself.
    if (el) boxes.current.get(el)!.insert(label);
  };

  const sheet: SheetContext = {
    part,
    units,
    bindings,
    names,
    evaluation,
    results,
    datasets,
    specs,
    sectionListId: listId,
    edit,
    register,
    activate: (el) => {
      active.current = el;
    },
    move,
    pasteBlock,
    selected,
    select,
  };

  const rows = rowsOf(part);
  const shown = rows.find((r) => r.piece.id === selected) ?? rows.at(-1);
  const add = (shape: string) => {
    const piece = startPiece(part, shape, bindings, startSection(datasets, units));
    fresh.current = piece.id;
    select(piece.id);
    edit((p) => addPiece(p, piece, bindings));
  };
  useEffect(() => {
    if (!fresh.current) return;
    const line = ref.current?.querySelector(`li[data-row="${fresh.current}"]`);
    if (!line) return;
    fresh.current = undefined;
    line.scrollIntoView?.({ block: 'nearest' });
    go(line.querySelector<HTMLInputElement>('input[data-box]') ?? undefined);
  });

  // Own parts that can go inside this one: not itself, nor one that already has it inside.
  const candidates = useMemo(() => {
    const latest = new Map<string, Part>();
    for (const p of [...library, ...doc.scoped.parts]) latest.set(p.id, p);
    return [...latest.values()].filter((p) => p.id !== part.id && !innerIds(p).has(part.id));
  }, [library, doc.scoped.parts, part.id]);

  const saved = savedForAll(part, library);
  const uses = countUses(doc, part);
  const elsewhere = usedOn(doc, part).filter((e) => e.id !== equipment.id);
  // Twice on this equipment only: say so by its own tag.
  const others = elsewhere.length > 0 ? elsewhere : [equipment];
  const plateId = materialSpecId ?? effectivePlate(equipment, doc.settings.formDefaults);
  const plate = specs.find((s) => s.id === plateId);
  const vesselPlate = specs.find((s) => s.id === effectivePlate(equipment, doc.settings.formDefaults))?.name;
  const odd = oddSections(part, plate, (id) => results.get(id)?.results[0]?.material?.familyId);
  const overcut = evaluation.diagnostics.some((d) => d.code === 'line.negative-mass');
  const chosenResults = shown && results.get(shown.piece.id)?.results;

  return (
    <Sheet.Provider value={sheet}>
      <dialog
        ref={ref}
        className={styles.sheet}
        aria-labelledby={titleId}
        data-testid="custom-part"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <SectionList id={listId} />
        <header className={styles.header}>
          <div className={styles.title}>
            <label id={titleId} htmlFor={`${titleId}-n`} className={styles.fieldLabel}>
              {t('customPart.name')}
            </label>
            <input
              id={`${titleId}-n`}
              className={styles.partName}
              value={part.name}
              autoComplete="off"
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const name = e.target.value;
                if (name.trim() !== '') edit((p) => ({ ...p, name }), 'name');
              }}
            />
          </div>
          <div className={styles.total} aria-live="polite">
            <span className={styles.fieldLabel}>{t('customPart.total')}</span>
            <strong data-testid="part-kg">{massText(evaluation.finishedKg, units)}</strong>
            {use && use.instance.qty > 1 && (
              <span className={styles.typeName}>
                {tf('customPart.totalOf', {
                  qty: use.instance.qty,
                  kg: massText(evaluation.finishedKg * use.instance.qty, units),
                })}
              </span>
            )}
          </div>
          <div className={styles.headActions}>
            <button type="button" className={dialog.secondary} disabled={!canUndo} onClick={undo}>
              {t('customPart.undo')}
            </button>
            <button type="button" className={dialog.secondary} disabled={!canRedo} onClick={redo}>
              {t('customPart.redo')}
            </button>
            <button
              type="button"
              className={dialog.secondary}
              disabled={!libraryReady || saved === 'yes' || rows.length === 0}
              onClick={() => {
                setMessage(undefined);
                saveForAll().catch((e: unknown) =>
                  setMessage(
                    tf('customPart.saveFailed', { message: e instanceof Error ? e.message : String(e) }),
                  ),
                );
              }}
            >
              {t('customPart.saveAll')}
            </button>
            <button type="button" className={dialog.primary} onClick={close}>
              {t('customPart.done')}
            </button>
          </div>
          <p className={styles.saved} role="status" data-testid="part-saved">
            {t(
              saved === 'yes'
                ? 'customPart.savedAll'
                : saved === 'earlier'
                  ? 'customPart.changedSince'
                  : 'customPart.savedProject',
            )}
            {units !== doc.unitSystem &&
              ` ${t(units === 'imperial' ? 'customPart.inchNote' : 'customPart.mmNote')}`}
          </p>
        </header>
        {message && (
          <p role="alert" className={styles.banner} data-tone="error">
            {message}
          </p>
        )}
        {uses > 1 && (
          <p className={styles.banner}>
            {tf('customPart.usedElsewhere', { list: others.map((e) => e.tag).join(', ') })}{' '}
            <button type="button" className={styles.link} onClick={makeCopy}>
              {t('customPart.makeCopy')}
            </button>
          </p>
        )}
        {odd.length > 0 && plate && (
          <p className={styles.banner} data-testid="odd-sections">
            {tf('customPart.oddSections', {
              list: odd.map((p) => p.note ?? t('customPart.shape.section')).join(', '),
              now: results.get(odd[0]!.id)!.results[0]!.material!.specName,
              plate: plate.name,
            })}{' '}
            <button
              type="button"
              className={styles.link}
              onClick={() =>
                edit((p) =>
                  odd.reduce(
                    (q, piece) => setPiece(q, piece.id, materialChange(piece, specs, plate.id), bindings),
                    p,
                  ),
                )
              }
            >
              {tf('customPart.oddSectionsFix', { plate: plate.name })}
            </button>
          </p>
        )}
        <div className={styles.body}>
          <ShapePicker
            onPick={add}
            saved={candidates}
            onPart={(inner) => {
              const next = addPart(part, inner);
              const why = problemOf(next);
              setMessage(why);
              if (why) return;
              select(next.parts!.at(-1)!.id);
              edit((p) => addPart(p, inner));
            }}
          />
          <main className={styles.main}>
            <SizesTable onInsert={insert} />
            <section aria-label={t('customPart.pieces')}>
              <h3 className={styles.groupLabel}>{t('customPart.pieces')}</h3>
              {rows.length === 0 ? (
                <div className={styles.empty}>
                  <p>{t('customPart.empty')}</p>
                  <div className={styles.chips} role="group" aria-label={t('customPart.examples')}>
                    <span className={styles.groupLabel}>{t('customPart.examples')}</span>
                    {EXAMPLES.map((key) => (
                      <button
                        key={key}
                        type="button"
                        className={styles.chip}
                        onClick={() => edit((p) => withExample(p, key, bindings))}
                      >
                        {t(`customPart.example.${key}`)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <ol className={styles.pieces}>
                    {rows.map((row, i) => {
                      const newer =
                        row.type === 'part' ? newerInner(row.piece.part, doc, library) : undefined;
                      return (
                        <PieceRow
                          key={row.piece.id}
                          row={row}
                          n={i + 1}
                          newer={newer && (() => edit((p) => withNewer(p, row.piece.id, newer, bindings)))}
                        />
                      );
                    })}
                  </ol>
                  <p className={styles.note}>{t('customPart.holeHint')}</p>
                  {overcut && (
                    <p role="alert" className={styles.error}>
                      {t('customPart.error.nothingLeft')}
                    </p>
                  )}
                </>
              )}
            </section>
          </main>
          <aside className={styles.side} aria-label={t('customPart.picture')}>
            <PiecePicture row={shown} />
            <AllPieces rows={rows} />
            {chosenResults && chosenResults.length > 0 && (
              <details className={styles.how}>
                <summary>{t('customPart.how')}</summary>
                {chosenResults.map((r) => (
                  <p key={r.id}>{r.basis}</p>
                ))}
              </details>
            )}
            <UseSettings
              doc={doc}
              equipment={equipment}
              spot={open.spot}
              instance={use?.instance}
              siteFitted={use?.siteFitted}
              plate={vesselPlate}
            />
          </aside>
        </div>
      </dialog>
    </Sheet.Provider>
  );
}

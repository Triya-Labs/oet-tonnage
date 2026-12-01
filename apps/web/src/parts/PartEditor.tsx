// Part authoring screen (PRD §12.6, ADR-0050): part header, inputs with bindings, the primitive list with each
// row's kernel weight, an inspector for the selected primitive, a live schematic preview and the test harness
// ("evaluate at shell OD = 3000"). The draft is weighed only by the kernel (`evaluatePart`). Opened through
// `usePartEditorStore().open(...)`; lazy-loaded by the workbench.
import {
  CATEGORIES,
  compilePart,
  createEvaluationContext,
  evaluatePart,
  unitLabel,
  materialCatalogFromDataset,
  type Binding,
  type Category,
  type Diagnostic,
  type Part,
  type PartInput,
  type PartPrimitive,
  type Primitive,
  type PrimitiveResult,
} from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { t, type StringKey } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import dialog from '../package/Dialog.module.css';
import { useEvaluationStore } from '../store/evaluation';
import { createProject } from '../store/defaults';
import { selectDoc, useProjectStore } from '../store/project';
import {
  bumpPatch,
  formatPartMass,
  inputColumns,
  issuesByCell,
  newInput,
  newPrimitive,
  paramFieldText,
  parsePoints,
  pointsText,
  primitiveColumns,
  renameInput,
  stripPartName,
  uniqueId,
  usedBindings,
  withParamField,
  withPoints,
} from './authoring';
import { isDirty, usePartEditorStore, type PartEditorSession } from './editorStore';
import { kindSpec } from './kinds';
import { PartPreview } from './PartPreview';
import { profileShape } from './profile';
import { ProfileEditor } from './ProfileEditor';
import { replacesUsedVersion, savePart, useLibraryPartSink, type PartSaveScope } from './save';
import styles from './PartEditor.module.css';

const ID_PREFIX = 'preview';
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type);
}

const changeKey = (table: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `${table}:${c.rowId}:${c.columnId}` : undefined;

/** A text field that keeps what is typed (`1.` stays `1.`) and commits each change. */
function useDraftText(model: string, same: (text: string) => boolean): [string, (v: string) => void] {
  // Only a change of the model from elsewhere (undo, another field) resets the text (state adjusted in render).
  const [state, setState] = useState({ text: model, model });
  let text = state.text;
  if (state.model !== model) {
    text = same(state.text) ? state.text : model;
    setState({ text, model });
  }
  return [text, (v: string) => setState({ text: v, model })];
}

function ParamField({
  prim,
  name,
  unit,
  required,
  onChange,
}: {
  prim: PartPrimitive;
  name: string;
  unit: string;
  required: boolean;
  onChange: (p: PartPrimitive, key: string) => void;
}) {
  const id = useId();
  const model = paramFieldText(prim, name);
  const [text, setText] = useDraftText(
    model,
    (v) => paramFieldText(withParamField(prim, name, v), name) === model,
  );
  return (
    <label className={styles.paramField} htmlFor={id}>
      <span className={styles.paramName}>
        {name}
        {required ? '' : ` (${t('parts.inspector.optional')})`}
        <span className={styles.paramUnit}>{unit === 'label' ? t('parts.inspector.label') : unit}</span>
      </span>
      <input
        id={id}
        type="text"
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(withParamField(prim, name, e.target.value), `inspector:${prim.id}:${name}`);
        }}
      />
    </label>
  );
}

function PointsField({
  prim,
  name,
  onChange,
}: {
  prim: PartPrimitive;
  name: string;
  onChange: (p: PartPrimitive, key: string) => void;
}) {
  const id = useId();
  const model = pointsText(prim, name);
  const [text, setText] = useDraftText(model, (v) => {
    const parsed = parsePoints(v);
    return parsed.ok && pointsText(withPoints(prim, name, parsed.points), name) === model;
  });
  const parsed = parsePoints(text);
  return (
    <label className={`${styles.paramField} ${styles.pointsField}`} htmlFor={id}>
      <span className={styles.paramName}>
        {name}
        <span className={styles.paramUnit}>{t('parts.inspector.pointsUnit')}</span>
      </span>
      <textarea
        id={id}
        rows={Math.min(8, Math.max(3, text.split('\n').length))}
        spellCheck={false}
        value={text}
        aria-invalid={!parsed.ok || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const p = parsePoints(e.target.value);
          if (p.ok) onChange(withPoints(prim, name, p.points), `inspector:${prim.id}:${name}`);
        }}
      />
      {!parsed.ok && <span className={styles.fieldError}>{parsed.message}</span>}
      <span className={dialog.hint}>{t('parts.inspector.pointsHint')}</span>
    </label>
  );
}

function Inspector({
  prim,
  result,
  expanded,
  names,
  scope,
  onChange,
}: {
  prim: PartPrimitive | undefined;
  result: PrimitiveResult | undefined;
  /** The selected primitive as the kernel expanded it at the test harness values. */
  expanded: Primitive | undefined;
  names: readonly string[];
  scope: Readonly<Record<string, number>>;
  onChange: (p: PartPrimitive, key: string) => void;
}) {
  if (!prim) return <p className={dialog.hint}>{t('parts.inspector.none')}</p>;
  const spec = kindSpec(prim.kind);
  const shape = profileShape(prim);
  return (
    <section className={styles.inspector} aria-labelledby="part-inspector-title" data-testid="part-inspector">
      <h3 id="part-inspector-title" className={styles.sectionTitle}>
        {tf('parts.inspector.title', { id: prim.id, kind: t(`parts.kind.${prim.kind}` as StringKey) })}
      </h3>
      <div className={styles.paramGrid}>
        {spec.params.map((p) =>
          p.unit === 'points' ? (
            shape?.param === p.name ? null : (
              <PointsField key={`${prim.id}:${p.name}`} prim={prim} name={p.name} onChange={onChange} />
            )
          ) : (
            <ParamField
              key={`${prim.id}:${p.name}`}
              prim={prim}
              name={p.name}
              unit={p.unit}
              required={p.required}
              onChange={onChange}
            />
          ),
        )}
      </div>
      {shape && (
        <ProfileEditor
          key={`${prim.id}:${shape.param}`}
          prim={prim}
          shape={shape}
          names={names}
          expanded={expanded}
          scope={scope}
          onChange={onChange}
          textEditor={<PointsField prim={prim} name={shape.param} onChange={onChange} />}
        />
      )}
      {result && <p className={styles.basis}>{result.basis}</p>}
    </section>
  );
}

function HarnessField({
  binding,
  value,
  placeholder,
  onChange,
}: {
  binding: Binding;
  value: number | undefined;
  placeholder: string;
  onChange: (v: number | undefined) => void;
}) {
  const id = useId();
  const model = value === undefined ? '' : String(value);
  const [text, setText] = useDraftText(
    model,
    (v) => (NUMBER.test(v.trim()) ? String(Number(v)) : '') === model,
  );
  return (
    <label className={dialog.field} htmlFor={id}>
      <span>
        {binding} <span className={dialog.muted}>· {t(`parts.binding.${binding}` as StringKey)}</span>
      </span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const s = e.target.value.trim();
          onChange(NUMBER.test(s) ? Number(s) : undefined);
        }}
      />
    </label>
  );
}

function Diagnostics({ items, part }: { items: readonly Diagnostic[]; part: Part }) {
  if (items.length === 0) return <p className={dialog.hint}>{t('parts.diagnostics.none')}</p>;
  return (
    <ul className={dialog.diagnostics} data-testid="part-diagnostics">
      {items.map((d, i) => (
        <li key={i} data-severity={d.severity}>
          {stripPartName(d.message, part)}
        </li>
      ))}
    </ul>
  );
}

function Editor({ session }: { session: PartEditorSession }) {
  const draft = session.history.present;
  const store = usePartEditorStore;
  const edit = store((s) => s.edit);
  const env = useEvaluationStore((s) => s.env);
  const doc = useProjectStore(selectDoc);
  const sink = useLibraryPartSink();
  const [confirmClose, setConfirmClose] = useState(false);
  const [saveState, setSaveState] = useState<
    { kind: 'saved'; scope: PartSaveScope } | { kind: 'error'; message: string } | null
  >(null);
  const nameId = useId();
  const idId = useId();
  const versionId = useId();
  const categoryId = useId();
  const tagsId = useId();
  const qtyId = useId();
  const ref = useRef<HTMLDialogElement>(null);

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

  // ── kernel ───────────────────────────────────────────────────────────────────────────────────────
  const fallbackDoc = useMemo(
    () =>
      createProject({
        newId: () => '00000000-0000-7000-8000-000000000000',
        now: '2026-01-01T00:00:00Z',
        name: 'Preview',
      }),
    [],
  );
  const ctx = useMemo(
    () => (env ? createEvaluationContext(doc ?? fallbackDoc, env) : null),
    [env, doc, fallbackDoc],
  );
  const compiled = useMemo(() => compilePart(draft, { tables: ctx?.parts.tables }), [draft, ctx]);
  const evaluation = useMemo(
    () =>
      ctx
        ? evaluatePart(
            ctx,
            compiled,
            { qty: session.harness.qty },
            { bindings: session.harness.bindings, id: ID_PREFIX },
          )
        : null,
    [ctx, compiled, session.harness],
  );
  const issues = useMemo(() => issuesByCell(compiled.issues, draft), [compiled, draft]);
  const weights = useMemo(() => {
    const m = new Map<PartPrimitive, PrimitiveResult>();
    draft.primitives.forEach((p, i) => {
      const r = evaluation?.primitives[i];
      if (r) m.set(p, r);
    });
    return m;
  }, [draft, evaluation]);
  const specs = useMemo(() => {
    const builtin = env?.datasets ? (materialCatalogFromDataset(env.datasets).catalog.builtin ?? []) : [];
    return [...builtin, ...(doc?.scoped.specs ?? [])];
  }, [env, doc]);
  const unitSystem = doc?.unitSystem ?? 'metric';

  // ── columns ──────────────────────────────────────────────────────────────────────────────────────
  const inputCols = useMemo(() => inputColumns({ evaluation: evaluation?.expansion.inputs }), [evaluation]);
  const primCols = useMemo(
    () => primitiveColumns({ part: draft, issues, specs, weights, unitSystem }),
    [draft, issues, specs, weights, unitSystem],
  );

  const setInputs = (rows: PartInput[], change: TableChange) => {
    let next: Part = draft;
    if (change.type === 'edit' && change.columnId === 'name') {
      const before = draft.inputs.findIndex((i) => i.name === change.rowId);
      const after = rows[before];
      if (before >= 0 && after && after.name !== change.rowId)
        next = renameInput(draft, change.rowId, after.name);
    }
    edit({ ...next, inputs: rows }, changeKey('inputs', change));
  };
  const setPrimitives = (rows: PartPrimitive[], change: TableChange) => {
    edit({ ...draft, primitives: rows }, changeKey('primitives', change));
    if (change.type === 'edit' && change.columnId === 'id' && session.selectedId === change.rowId) {
      const at = draft.primitives.findIndex((d) => d.id === change.rowId);
      store.getState().select(rows[at]?.id);
    }
  };

  const selected = draft.primitives.find((p) => p.id === session.selectedId);
  const selectedResult = selected ? weights.get(selected) : undefined;
  const selectedIndex = selected ? draft.primitives.indexOf(selected) : -1;
  const selectedExpanded = selectedIndex >= 0 ? evaluation?.expansion.primitives[selectedIndex] : undefined;
  const inputNames = useMemo(() => draft.inputs.map((i) => i.name), [draft.inputs]);
  const inputScope = useMemo(
    () => Object.fromEntries((evaluation?.expansion.inputs ?? []).map((i) => [i.name, i.value])),
    [evaluation],
  );
  const bindings = usedBindings(draft);
  const errors = (evaluation?.diagnostics ?? []).filter((d) => d.severity === 'error').length;
  const used = replacesUsedVersion(doc, draft);
  // Saving over an id + version that rows of this project use changes their weights (a built-in copy too).
  const overwrites = isDirty(session) && used > 0;
  const dirty = isDirty(session);

  const requestClose = () => {
    if (dirty) setConfirmClose(true);
    else store.getState().close();
  };

  const save = async (scope: PartSaveScope) => {
    const out = await savePart(draft, scope);
    if (out.ok) {
      store.getState().markSaved(scope);
      setSaveState({ kind: 'saved', scope });
    } else {
      const first = out.diagnostics.find((d) => d.severity === 'error');
      setSaveState({
        kind: 'error',
        message: out.error ?? (first ? stripPartName(first.message, draft) : t('parts.save.failed')),
      });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) store.getState().undo();
    else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) store.getState().redo();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const tables = draft.tables ?? [];
  const canUndo = store((s) => s.canUndo);
  const canRedo = store((s) => s.canRedo);

  return (
    <dialog
      ref={ref}
      className={styles.editor}
      aria-labelledby={`${nameId}-title`}
      data-testid="part-editor"
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onKeyDown={onKeyDown}
    >
      <header className={styles.header}>
        <h2 id={`${nameId}-title`} className={styles.title}>
          {t('parts.editor.title')}
          <span className={styles.origin}>{t(`parts.origin.${session.origin.layer}` as StringKey)}</span>
          {dirty && <span className={styles.dirty}>{t('parts.editor.unsaved')}</span>}
        </h2>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={dialog.secondary}
            disabled={!canUndo}
            onClick={() => store.getState().undo()}
          >
            {t('parts.editor.undo')}
          </button>
          <button
            type="button"
            className={dialog.secondary}
            disabled={!canRedo}
            onClick={() => store.getState().redo()}
          >
            {t('parts.editor.redo')}
          </button>
          <button type="button" className={dialog.secondary} onClick={requestClose}>
            {t('parts.editor.close')}
          </button>
        </div>
      </header>

      {confirmClose && (
        <div className={styles.confirm} role="alertdialog" aria-label={t('parts.editor.discardTitle')}>
          <span>{t('parts.editor.discardTitle')}</span>
          <button type="button" className={dialog.secondary} onClick={() => setConfirmClose(false)} autoFocus>
            {t('parts.editor.keepEditing')}
          </button>
          <button type="button" className={dialog.primary} onClick={() => store.getState().close()}>
            {t('parts.editor.discard')}
          </button>
        </div>
      )}

      <div className={styles.meta}>
        <label className={dialog.field} htmlFor={nameId}>
          {t('parts.meta.name')}
          <input
            id={nameId}
            type="text"
            value={draft.name}
            onChange={(e) => edit({ ...draft, name: e.target.value }, 'meta:name')}
          />
        </label>
        <label className={dialog.field} htmlFor={idId}>
          {t('parts.meta.id')}
          <input
            id={idId}
            type="text"
            spellCheck={false}
            value={draft.id}
            onChange={(e) => edit({ ...draft, id: e.target.value.trim() }, 'meta:id')}
          />
        </label>
        <label className={`${dialog.field} ${styles.narrow}`} htmlFor={versionId}>
          {t('parts.meta.version')}
          <input
            id={versionId}
            type="text"
            spellCheck={false}
            value={draft.version}
            onChange={(e) => edit({ ...draft, version: e.target.value.trim() }, 'meta:version')}
          />
        </label>
        <label className={dialog.field} htmlFor={categoryId}>
          {t('parts.meta.category')}
          <select
            id={categoryId}
            value={draft.category}
            onChange={(e) => edit({ ...draft, category: e.target.value as Category })}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={dialog.field} htmlFor={tagsId}>
          {t('parts.meta.tags')}
          <input
            id={tagsId}
            type="text"
            value={draft.tags.join(', ')}
            onChange={(e) =>
              edit(
                {
                  ...draft,
                  tags: e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter((s) => s !== ''),
                },
                'meta:tags',
              )
            }
          />
        </label>
      </div>

      <div className={styles.body}>
        <div className={styles.left}>
          <section aria-labelledby="part-inputs-title">
            <h3 id="part-inputs-title" className={styles.sectionTitle}>
              {t('parts.inputs.label')}
            </h3>
            <EditableTable<PartInput>
              label={t('parts.inputs.label')}
              columns={inputCols}
              rows={draft.inputs}
              getRowId={(r) => r.name}
              onChange={setInputs}
              className={`${styles.table}`}
              createRow={() => newInput(draft.inputs)}
              emptyHint={t('parts.inputs.empty')}
            />
            {tables.length > 0 && (
              <p className={dialog.hint} data-testid="part-tables">
                {tables
                  .map((tb) =>
                    tf('parts.tables.one', {
                      name: tb.name,
                      key: tb.keyInput,
                      drives: [...new Set(tb.rows.flatMap((r) => Object.keys(r.values)))].join(', '),
                      rows: tb.rows.length,
                    }),
                  )
                  .join(' ')}{' '}
                {t('parts.tables.later')}
              </p>
            )}
          </section>

          <section
            aria-labelledby="part-prims-title"
            onFocus={(e) => {
              const tr = (e.target as HTMLElement).closest('tr[aria-rowindex]');
              const i = tr ? Number(tr.getAttribute('aria-rowindex')) - 2 : -1;
              const row = draft.primitives[i];
              if (row) store.getState().select(row.id);
            }}
          >
            <h3 id="part-prims-title" className={styles.sectionTitle}>
              {t('parts.prims.label')}
            </h3>
            <EditableTable<PartPrimitive>
              label={t('parts.prims.label')}
              columns={primCols}
              rows={draft.primitives}
              getRowId={(r) => r.id}
              onChange={setPrimitives}
              className={`${styles.table}`}
              createRow={() => newPrimitive('plate-rect', draft.primitives)}
              duplicateRow={(r) => ({
                ...r,
                id: uniqueId(
                  r.id,
                  draft.primitives.map((p) => p.id),
                ),
              })}
              highlightRowId={session.selectedId}
              emptyHint={t('parts.prims.empty')}
            />
          </section>

          <Inspector
            prim={selected}
            result={selectedResult}
            expanded={selectedExpanded}
            names={inputNames}
            scope={inputScope}
            onChange={(p, key) =>
              edit({ ...draft, primitives: draft.primitives.map((x) => (x === selected ? p : x)) }, key)
            }
          />
        </div>

        <aside className={styles.right} aria-label={t('parts.side.label')}>
          <div className={styles.viewSwitch} role="radiogroup" aria-label={t('parts.preview.view')}>
            {(['elevation', 'plan'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={session.view === v}
                className={styles.viewButton}
                onClick={() => store.getState().setView(v)}
              >
                {t(`parts.preview.${v}`)}
              </button>
            ))}
          </div>
          <PartPreview
            primitives={evaluation?.expansion.primitives ?? []}
            idPrefix={ID_PREFIX}
            view={session.view}
            selectedId={session.selectedId}
            onSelect={(id) => store.getState().select(id)}
          />

          <section className={styles.harness} aria-labelledby="part-harness-title" data-testid="part-harness">
            <h3 id="part-harness-title" className={styles.sectionTitle}>
              {t('parts.harness.title')}
            </h3>
            <div className={styles.harnessGrid}>
              {bindings.map((b) => (
                <HarnessField
                  key={b}
                  binding={b}
                  value={session.harness.bindings[b]}
                  placeholder={tf('parts.harness.placeholder', {
                    value: draft.inputs.find((i) => i.binding === b)?.default ?? 0,
                  })}
                  onChange={(v) => store.getState().setBinding(b, v)}
                />
              ))}
              <label className={dialog.field} htmlFor={qtyId}>
                {t('parts.harness.qty')}
                <input
                  id={qtyId}
                  type="text"
                  inputMode="numeric"
                  value={String(session.harness.qty)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isInteger(n) && n >= 1) store.getState().setHarness({ qty: n });
                  }}
                />
              </label>
            </div>
            {bindings.length === 0 && <p className={dialog.hint}>{t('parts.harness.noBindings')}</p>}
            <div className={styles.total} aria-live="polite">
              <span>{t('parts.harness.total')}</span>
              <span className={styles.totalValue} data-testid="part-total">
                {evaluation
                  ? `${formatPartMass(evaluation.finishedKg, unitSystem)} ${unitLabel('itemMass', unitSystem)}`
                  : '…'}
              </span>
            </div>
            {evaluation && (
              <details className={styles.basisList}>
                <summary>{t('parts.harness.basis')}</summary>
                <ul>
                  {evaluation.expansion.basis.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section aria-labelledby="part-diag-title">
            <h3 id="part-diag-title" className={styles.sectionTitle}>
              {t('parts.diagnostics.title')}
            </h3>
            <Diagnostics items={evaluation?.diagnostics ?? []} part={draft} />
          </section>
        </aside>
      </div>

      <footer className={styles.footer}>
        <span className={dialog.footerNote} role="status">
          {saveState?.kind === 'saved'
            ? t(`parts.save.saved.${saveState.scope}`)
            : saveState?.kind === 'error'
              ? saveState.message
              : overwrites
                ? tf('parts.save.overwrites', { version: draft.version, n: used })
                : errors > 0
                  ? tf('parts.save.errors', { n: errors })
                  : t('parts.save.ready')}
        </span>
        <button
          type="button"
          className={dialog.secondary}
          onClick={() => edit({ ...draft, version: bumpPatch(draft.version) })}
        >
          {tf('parts.save.bump', { version: bumpPatch(draft.version) })}
        </button>
        {sink && (
          <button type="button" className={dialog.secondary} onClick={() => void save('library')}>
            {t('parts.save.library')}
          </button>
        )}
        <button type="button" className={dialog.primary} disabled={!doc} onClick={() => void save('project')}>
          {t('parts.save.project')}
        </button>
      </footer>
    </dialog>
  );
}

/** The part editor while a session is open. Default export for `React.lazy`. */
export default function PartEditor() {
  const session = usePartEditorStore((s) => s.session);
  if (!session) return null;
  return <Editor session={session} />;
}

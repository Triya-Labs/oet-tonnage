// Revisions dialog (PRD §17–18, M3 item 9, ADR-0033): issue a revision of the selected equipment, list its issued
// revisions with their content hash checked, print an issued revision (PDF/XLSX carrying its rev and hash), and
// compare any two of {issued revisions, working state}. Every number shown comes from the kernel: the frozen
// snapshot results and `diffEquipmentResults`; the dialog only formats.
import { display, type Bucket, type Equipment, type UnitSystem, type RoundingTable } from '@oet/tonnage-core';
import { History } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { APP_VERSION } from '../app/version';
import { computedColumn, EditableTable, type Column } from '../components/table';
import { loadEnvironment, type LoadedEnvironment } from '../datasets/environment';
import { familyNames } from '../reports/families';
import { equipmentResult, useEvaluationStore } from '../store/evaluation';
import { projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { mintId, selectDoc, useProjectStore } from '../store/project';
import { formatSummaryMass } from '../workbench/format';
import { WEIGHT_KINDS } from '../workbench/weights';
import {
  cleanProfile,
  compareRevisions,
  defaultSides,
  issueDefaults,
  issueEquipmentRevision,
  revisionRows,
  sideFromKey,
  sideKey,
  validateIssue,
  type CompareSide,
  type IssueErrors,
  type IssueForm,
  type RevisionRow,
} from './revisions';
import styles from './Revisions.module.css';

export interface RevisionsDialogProps {
  equipmentId: string;
  onClose: () => void;
  /** Evaluation environment (tests inject one); defaults to the app's datasets. */
  loadEnv?: () => Promise<LoadedEnvironment>;
  /** Clock, ms since the epoch (tests). */
  now?: () => number;
}

interface Fmt {
  system: UnitSystem;
  rounding: RoundingTable | undefined;
}

function mass(kg: number | undefined, f: Fmt): string {
  const d = formatSummaryMass(kg, f.system, f.rounding);
  return `${d.text} ${d.unit}`;
}

/** A signed change: "+0.60 t", "−0.12 t", "0.00 t". Formatting only; the delta is the kernel's. */
function signed(kg: number, quantity: 'summaryMass' | 'itemMass', f: Fmt): string {
  const d = display(Math.abs(kg), quantity, f.system, f.rounding ? { rounding: f.rounding } : {});
  const sign = d.value === 0 ? '' : kg > 0 ? '+' : '−';
  return `${sign}${d.text} ${d.unit}`;
}

function item(kg: number | undefined, f: Fmt): string {
  if (kg === undefined) return '—';
  const d = display(kg, 'itemMass', f.system, f.rounding ? { rounding: f.rounding } : {});
  return `${d.text} ${d.unit}`;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function when(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso : dateFormat.format(ms);
}

const shortHash = (h: string) => `${h.slice(0, 15)}…`;

function inputLabel(key: string): string {
  const k = `rev.input.${key}` as StringKey;
  try {
    const s = t(k);
    return s === undefined ? key : s;
  } catch {
    return key;
  }
}

function errorText(problem: IssueErrors[keyof IssueErrors], rev: string): string | undefined {
  if (!problem) return undefined;
  return t(`rev.error.${problem}`, { rev });
}

function TextField({
  ref,
  ...props
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  hint?: string;
  title?: string;
  placeholder?: string;
  size: 's' | 'm' | 'l';
  ref?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const describedBy = props.error ? `${id}-err` : props.hint ? `${id}-hint` : undefined;
  return (
    <div className={styles.field} data-size={props.size}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {props.label}
      </label>
      <input
        ref={ref}
        id={id}
        className={styles.input}
        value={props.value}
        placeholder={props.placeholder}
        title={props.title}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.error ? (
        <span id={`${id}-err`} className={styles.fieldError}>
          {props.error}
        </span>
      ) : (
        props.hint && (
          <span id={`${id}-hint`} className={styles.fieldHint}>
            {props.hint}
          </span>
        )
      )}
    </div>
  );
}

// ── issue form ──────────────────────────────────────────────────────────────────────────────────

function IssueSection({
  firstRef,
  ...props
}: {
  equipment: Equipment;
  ready: boolean;
  busy: boolean;
  onIssue: (form: IssueForm) => void;
  firstRef: React.Ref<HTMLInputElement>;
}) {
  const { equipment } = props;
  const doc = useProjectStore(selectDoc)!;
  const profile = useProjectFilesStore((s) => s.profile);
  const [form, setForm] = useState<IssueForm>(() => issueDefaults(equipment, profile));
  const [tried, setTried] = useState(false);
  const [personTouched, setPersonTouched] = useState(false);

  // Follow the working rev after an issue (or undo): reset the rev labels, keep the person.
  const [shownRev, setShownRev] = useState(equipment.workingRev);
  if (shownRev !== equipment.workingRev) {
    setShownRev(equipment.workingRev);
    const d = issueDefaults(equipment);
    setForm((f) => ({ ...f, rev: d.rev, nextWorkingRev: d.nextWorkingRev, reason: '' }));
    setTried(false);
  }
  // The stored profile loads after start-up: fill the person in unless the user has typed.
  const [shownProfile, setShownProfile] = useState(profile);
  if (shownProfile !== profile) {
    setShownProfile(profile);
    if (profile && !personTouched) setForm((f) => ({ ...f, preparedBy: { ...profile } }));
  }

  const errors = validateIssue(doc, equipment.id, form);
  // "Required" waits for a submit; clashes show as soon as they are typed.
  const shown = (field: keyof IssueErrors, rev: string) =>
    errors[field] === 'required' && !tried ? undefined : errorText(errors[field], rev);
  const setRev = (rev: string) => {
    // Typing the rev moves the default next label along unless the user changed it.
    setForm((f) => {
      const followed = f.nextWorkingRev === issueDefaults({ workingRev: f.rev.trim() || ' ' }).nextWorkingRev;
      return {
        ...f,
        rev,
        nextWorkingRev:
          followed && rev.trim() !== ''
            ? issueDefaults({ workingRev: rev.trim() }).nextWorkingRev
            : f.nextWorkingRev,
      };
    });
  };
  const setPerson = (patch: Partial<IssueForm['preparedBy']>) => {
    setPersonTouched(true);
    setForm((f) => ({ ...f, preparedBy: { ...f.preparedBy, ...patch } }));
  };
  const submit = () => {
    setTried(true);
    if (Object.keys(errors).length > 0 || !props.ready || props.busy) return;
    props.onIssue(form);
  };

  return (
    <section className={styles.section} aria-labelledby="rev-issue-h">
      <h3 id="rev-issue-h" className={styles.sectionTitle}>
        {t('rev.issue.heading')}
      </h3>
      <p className={styles.muted}>{t('rev.issue.intro', { tag: equipment.tag })}</p>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          ref={firstRef}
          label={t('rev.issue.rev')}
          size="s"
          value={form.rev}
          onChange={setRev}
          error={shown('rev', form.rev.trim())}
          title={t('rev.issue.revHint')}
        />
        <TextField
          label={t('rev.issue.next')}
          size="s"
          value={form.nextWorkingRev}
          onChange={(v) => setForm((f) => ({ ...f, nextWorkingRev: v }))}
          error={shown('nextWorkingRev', form.nextWorkingRev.trim())}
          title={t('rev.issue.nextHint')}
        />
        <TextField
          label={t('rev.issue.name')}
          size="m"
          value={form.preparedBy.name}
          onChange={(name) => setPerson({ name })}
          error={shown('name', '')}
        />
        <TextField
          label={t('rev.issue.initials')}
          size="s"
          value={form.preparedBy.initials ?? ''}
          onChange={(initials) => setPerson({ initials })}
        />
        <TextField
          label={t('rev.issue.company')}
          size="m"
          value={form.preparedBy.company ?? ''}
          onChange={(company) => setPerson({ company })}
        />
        <TextField
          label={t('rev.issue.reason')}
          size="l"
          value={form.reason}
          placeholder={t('rev.issue.reasonPlaceholder')}
          onChange={(v) => setForm((f) => ({ ...f, reason: v }))}
        />
        <div className={styles.formActions}>
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            disabled={!props.ready || props.busy}
            title={props.ready ? undefined : t('rev.issue.notReady')}
          >
            {props.busy ? t('rev.issue.busy') : t('rev.issue.submit', { rev: form.rev.trim() || '…' })}
          </button>
        </div>
      </form>
      <p className={styles.hint}>{t('rev.issue.profileNote')}</p>
    </section>
  );
}

// ── issued revisions ────────────────────────────────────────────────────────────────────────────

function listColumns(f: Fmt): Column<RevisionRow>[] {
  const text = (id: string, header: StringKey, get: (r: RevisionRow) => string, width: number) => ({
    ...computedColumn<RevisionRow>({ id, header: t(header), width, get, basis: () => undefined }),
    align: 'start' as const,
  });
  return [
    text('rev', 'rev.col.rev', (r) => r.rev, 64),
    text('issued', 'rev.col.issued', (r) => when(r.issuedAt), 168),
    text('preparedBy', 'rev.col.preparedBy', (r) => r.preparedBy, 180),
    text('reason', 'rev.col.reason', (r) => r.reason || '—', 180),
    computedColumn<RevisionRow>({
      id: 'fabrication',
      header: t('rev.col.fabrication'),
      width: 104,
      get: (r) => mass(r.fabricationKg, f),
      basis: () => undefined,
    }),
    computedColumn<RevisionRow>({
      id: 'operating',
      header: t('rev.col.operating'),
      width: 104,
      get: (r) => mass(r.operatingKg, f),
      basis: () => undefined,
    }),
    computedColumn<RevisionRow>({
      id: 'errors',
      header: t('rev.col.errors'),
      width: 64,
      get: (r) => r.errors,
      basis: () => undefined,
    }),
    {
      ...computedColumn<RevisionRow>({
        id: 'hash',
        header: t('rev.col.hash'),
        width: 150,
        get: (r) => shortHash(r.contentHash),
        basis: (r) => r.contentHash,
      }),
      align: 'start' as const,
    },
    {
      ...computedColumn<RevisionRow>({
        id: 'check',
        header: t('rev.col.check'),
        width: 96,
        get: (r) => (r.verified ? t('rev.check.ok') : t('rev.check.bad')),
        basis: (r) =>
          r.verified ? t('rev.check.okBasis', { hash: r.contentHash }) : t('rev.check.badBasis'),
      }),
      align: 'start' as const,
    },
  ];
}

/** Box height for a read-only grid of `n` ≥ 1 rows: header (two lines) + dense rows (≤ max) + status strip. */
function gridHeight(n: number, max: number): number {
  return 46 + 28 * Math.min(n, max) + 36;
}

function PrintControls({ rows, equipmentId }: { rows: RevisionRow[]; equipmentId: string }) {
  const [selected, setSelected] = useState(rows[0]?.id ?? '');
  const [busy, setBusy] = useState<'equipment-pdf' | 'equipment-xlsx' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Newly issued revisions become the selection.
  const [newest, setNewest] = useState(rows[0]?.id);
  if (newest !== rows[0]?.id) {
    setNewest(rows[0]?.id);
    setSelected(rows[0]?.id ?? '');
  }
  const id = useId();
  if (rows.length === 0) return null;
  const run = async (kind: 'equipment-pdf' | 'equipment-xlsx') => {
    const doc = selectDoc(useProjectStore.getState());
    const { result } = useEvaluationStore.getState();
    if (!doc || !result) return;
    setBusy(kind);
    setError(null);
    try {
      const [gen, names] = await Promise.all([import('../reports/generate'), familyNames()]);
      const file = await gen.generateReport(kind, {
        project: doc,
        result,
        equipmentId,
        snapshotId: selected,
        appVersion: APP_VERSION,
        generatedAt: new Date().toISOString(),
        familyNames: names,
      });
      gen.downloadReport(file);
    } catch (e) {
      setError(t('rev.print.failed', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={styles.controls}>
      <label className={styles.inline} htmlFor={id}>
        {t('rev.print.label')}
      </label>
      <select
        id={id}
        className={styles.select}
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
      >
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {t('rev.compare.rev', { rev: r.rev })}
          </option>
        ))}
      </select>
      {(['equipment-pdf', 'equipment-xlsx'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          className={styles.button}
          // Not `disabled`: a disabled button drops focus out of the dialog while the report is prepared.
          aria-disabled={busy !== null || undefined}
          aria-busy={busy === kind}
          onClick={() => {
            if (busy === null) void run(kind);
          }}
        >
          {busy === kind
            ? t('rev.print.busy')
            : t(kind === 'equipment-pdf' ? 'rev.print.pdf' : 'rev.print.xlsx')}
        </button>
      ))}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// ── compare ─────────────────────────────────────────────────────────────────────────────────────

interface WeightRow {
  id: Bucket;
  label: string;
  a: number;
  b: number;
  delta: number;
  basis: string;
}

interface LineRow {
  id: string;
  kind: 'added' | 'removed' | 'changed';
  label: string;
  category: string;
  a: number | undefined;
  b: number | undefined;
  delta: number;
  fields: string;
  basisA: string | undefined;
  basisB: string | undefined;
}

function weightColumns(f: Fmt): Column<WeightRow>[] {
  return [
    {
      ...computedColumn<WeightRow>({
        id: 'weight',
        header: t('rev.col.weight'),
        width: 140,
        get: (r) => r.label,
        basis: () => undefined,
      }),
      align: 'start' as const,
    },
    computedColumn<WeightRow>({
      id: 'from',
      header: t('rev.col.from'),
      width: 104,
      get: (r) => mass(r.a, f),
      basis: () => undefined,
    }),
    computedColumn<WeightRow>({
      id: 'to',
      header: t('rev.col.to'),
      width: 104,
      get: (r) => mass(r.b, f),
      basis: () => undefined,
    }),
    computedColumn<WeightRow>({
      id: 'delta',
      header: t('rev.col.delta'),
      width: 104,
      get: (r) => signed(r.delta, 'summaryMass', f),
      basis: (r) => r.basis,
    }),
  ];
}

function lineColumns(f: Fmt): Column<LineRow>[] {
  const start = <T,>(c: Column<T>): Column<T> => ({ ...c, align: 'start' });
  return [
    start(
      computedColumn<LineRow>({
        id: 'change',
        header: t('rev.col.change'),
        width: 88,
        get: (r) => t(`rev.change.${r.kind}`),
        basis: () => undefined,
      }),
    ),
    start(
      computedColumn<LineRow>({
        id: 'line',
        header: t('rev.col.line'),
        width: 220,
        get: (r) => r.label,
        basis: () => undefined,
      }),
    ),
    start(
      computedColumn<LineRow>({
        id: 'category',
        header: t('rev.col.category'),
        width: 120,
        get: (r) => r.category,
        basis: () => undefined,
      }),
    ),
    computedColumn<LineRow>({
      id: 'from',
      header: t('rev.col.from'),
      width: 96,
      get: (r) => item(r.a, f),
      basis: (r) => r.basisA,
    }),
    computedColumn<LineRow>({
      id: 'to',
      header: t('rev.col.to'),
      width: 96,
      get: (r) => item(r.b, f),
      basis: (r) => r.basisB,
    }),
    computedColumn<LineRow>({
      id: 'delta',
      header: t('rev.col.delta'),
      width: 96,
      get: (r) => signed(r.delta, 'itemMass', f),
      basis: () => undefined,
    }),
    start(
      computedColumn<LineRow>({
        id: 'fields',
        header: t('rev.col.fields'),
        width: 200,
        get: (r) => r.fields,
        basis: () => undefined,
      }),
    ),
  ];
}

function CompareSection({ equipment, rows, f }: { equipment: Equipment; rows: RevisionRow[]; f: Fmt }) {
  const doc = useProjectStore(selectDoc)!;
  const result = useEvaluationStore((s) => s.result);
  const evaluated = useEvaluationStore((s) => s.evaluated);
  const fromId = useId();
  const toId = useId();
  const [sides, setSides] = useState(() => defaultSides(rows));
  const [newest, setNewest] = useState(rows[0]?.id);
  if (newest !== rows[0]?.id) {
    setNewest(rows[0]?.id);
    setSides(defaultSides(rows));
  }
  const working = useMemo(() => {
    if (evaluated !== doc) return null;
    const r = equipmentResult(result, equipment.id);
    return r ? { equipment, result: r } : null;
  }, [evaluated, doc, result, equipment]);
  const comparison = useMemo(
    () => (sides ? compareRevisions(doc, working, sides.a, sides.b) : null),
    [doc, working, sides],
  );
  const wCols = useMemo(() => weightColumns(f), [f]);
  const lCols = useMemo(() => lineColumns(f), [f]);
  if (!sides) return null;

  const sideLabel = (rev: string, isWorking: boolean) =>
    isWorking ? t('rev.compare.working', { rev }) : t('rev.compare.rev', { rev });
  const options: { key: string; label: string }[] = [
    { key: 'working', label: t('rev.compare.working', { rev: equipment.workingRev }) },
    ...rows.map((r) => ({ key: r.id, label: t('rev.compare.rev', { rev: r.rev }) })),
  ];
  const pick = (which: 'a' | 'b', key: string) =>
    setSides((s) => s && { ...s, [which]: sideFromKey(key) as CompareSide });

  let body: ReactNode;
  if (!comparison) body = <p className={styles.muted}>{t('rev.compare.evaluating')}</p>;
  else {
    const from = sideLabel(comparison.revA, comparison.workingA);
    const to = sideLabel(comparison.revB, comparison.workingB);
    const d = comparison.diff;
    const weightRows: WeightRow[] = WEIGHT_KINDS.map((k) => ({
      id: k.id,
      label: t(k.label),
      a: d.weights[k.id].a.total,
      b: d.weights[k.id].b.total,
      delta: d.weights[k.id].delta.total,
      basis: `${t('rev.compare.weights', { from, to })}: ${signed(d.weights[k.id].delta.modelled, 'summaryMass', f)} modelled, ${signed(d.weights[k.id].delta.allowance, 'summaryMass', f)} allowance`,
    }));
    const lineRows: LineRow[] = d.lines.map((l) => ({
      id: l.lineId,
      kind: l.kind,
      label: l.kind === 'removed' ? l.a.label : l.b.label,
      category: l.kind === 'removed' ? l.a.category : l.b.category,
      a: l.kind === 'added' ? undefined : l.a.finishedKg,
      b: l.kind === 'removed' ? undefined : l.b.finishedKg,
      delta: l.deltaKg,
      fields: l.kind === 'changed' ? l.fields.map((x) => t(`rev.field.${x}`)).join(', ') : '—',
      basisA: l.kind === 'added' ? undefined : l.a.basis,
      basisB: l.kind === 'removed' ? undefined : l.b.basis,
    }));
    body = (
      <>
        <p className={styles.summary} role="status">
          {comparison.inputs.length > 0
            ? t('rev.compare.inputs', { fields: comparison.inputs.map(inputLabel).join(', ') })
            : t('rev.compare.noInputs')}{' '}
          {t('rev.compare.lines', d.counts)}
        </p>
        <div className={styles.compareGrids}>
          <div className={styles.gridBox} style={{ height: gridHeight(weightRows.length, 5) }}>
            <EditableTable<WeightRow>
              label={t('rev.compare.weights', { from, to })}
              columns={wCols}
              rows={weightRows}
              getRowId={(r) => r.id}
            />
          </div>
          {lineRows.length > 0 ? (
            <div className={styles.gridBox} style={{ height: gridHeight(lineRows.length, 8) }}>
              <EditableTable<LineRow>
                label={t('rev.compare.changes', { from, to })}
                columns={lCols}
                rows={lineRows}
                getRowId={(r) => r.id}
              />
            </div>
          ) : (
            <p className={styles.empty}>{t('rev.compare.noChanges')}</p>
          )}
        </div>
      </>
    );
  }

  return (
    <section className={styles.section} aria-labelledby="rev-compare-h">
      <h3 id="rev-compare-h" className={styles.sectionTitle}>
        {t('rev.compare.heading')}
      </h3>
      <div className={styles.controls}>
        <label className={styles.inline} htmlFor={fromId}>
          {t('rev.compare.from')}
        </label>
        <select
          id={fromId}
          className={styles.select}
          value={sideKey(sides.a)}
          onChange={(e) => pick('a', e.target.value)}
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <label className={styles.inline} htmlFor={toId}>
          {t('rev.compare.to')}
        </label>
        <select
          id={toId}
          className={styles.select}
          value={sideKey(sides.b)}
          onChange={(e) => pick('b', e.target.value)}
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {body}
    </section>
  );
}

// ── dialog ──────────────────────────────────────────────────────────────────────────────────────

export function RevisionsDialog({
  equipmentId,
  onClose,
  loadEnv = loadEnvironment,
  now = Date.now,
}: RevisionsDialogProps) {
  const doc = useProjectStore(selectDoc);
  const checkpoint = useProjectStore((s) => s.checkpoint);
  const envStatus = useEvaluationStore((s) => s.envStatus);
  const equipment = doc?.equipment.find((e) => e.id === equipmentId) ?? null;
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  // Escape closes even when focus has left the dialog (keys inside are handled by onKeyDown).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !dialogRef.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // The equipment can disappear (undo of its creation, another project opened): close.
  useEffect(() => {
    if (!equipment) onClose();
  }, [equipment, onClose]);

  const snapshots = doc?.snapshots;
  const rows = useMemo(
    () => (doc && snapshots ? revisionRows(doc, equipmentId) : []),
    // Rows depend only on the snapshots; verifying hashes on every keystroke would be wasted work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshots, equipmentId],
  );
  const system = doc?.unitSystem ?? 'metric';
  const rounding = doc?.settings.rounding;
  const f: Fmt = useMemo(() => ({ system, rounding }), [system, rounding]);
  const cols = useMemo(() => listColumns(f), [f]);

  if (!doc || !equipment) return null;

  const issue = async (form: IssueForm) => {
    setBusy(true);
    setNotice(null);
    try {
      const { env } = await loadEnv();
      const current = selectDoc(useProjectStore.getState());
      if (!current) return;
      const res = issueEquipmentRevision(current, env, equipmentId, form, {
        id: mintId(),
        issuedAt: new Date(now()).toISOString(),
        appVersion: APP_VERSION,
      });
      if (!res.ok) {
        setNotice({
          text: t('rev.issue.failed', { reason: res.diagnostics[0]?.message ?? '' }),
          error: true,
        });
        return;
      }
      checkpoint(res.project);
      void projectFiles()?.saveProfile(cleanProfile(form.preparedBy));
      const errors = res.snapshot.result.diagnostics.filter((d) => d.severity === 'error').length;
      const next = res.project.equipment.find((e) => e.id === equipmentId)?.workingRev ?? '';
      setNotice({
        text: [
          t('rev.issue.done', { rev: res.snapshot.rev, hash: shortHash(res.snapshot.contentHash), next }),
          errors > 0 ? t('rev.issue.doneErrors', { n: errors }) : '',
        ]
          .filter(Boolean)
          .join(' '),
        error: false,
      });
    } catch (e) {
      setNotice({
        text: t('rev.issue.failed', { reason: e instanceof Error ? e.message : String(e) }),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  // Focus stays in the dialog: Tab cycles, Escape closes; keys do not reach the workbench (undo shortcuts).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [
      ...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'input, select, button:not(:disabled), [tabindex="0"]',
      ) ?? []),
    ];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  return createPortal(
    <div className={styles.scrim}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.dialog}
        onKeyDown={onKeyDown}
      >
        <header className={styles.head}>
          <History aria-hidden="true" className={styles.headIcon} />
          <h2 id={titleId} className={styles.title}>
            {t('rev.title', { tag: equipment.tag })}
          </h2>
          <button type="button" className={styles.button} onClick={onClose}>
            {t('rev.close')}
          </button>
        </header>
        <div className={styles.body}>
          <IssueSection
            equipment={equipment}
            ready={envStatus !== 'error'}
            busy={busy}
            onIssue={(form) => void issue(form)}
            firstRef={firstRef}
          />
          {notice && (
            <p
              className={notice.error ? styles.error : styles.notice}
              role={notice.error ? 'alert' : 'status'}
            >
              {notice.text}
            </p>
          )}
          <section className={styles.section} aria-labelledby="rev-list-h">
            <h3 id="rev-list-h" className={styles.sectionTitle}>
              {t('rev.list.heading')}
            </h3>
            {rows.length > 0 ? (
              <div className={styles.gridBox} style={{ height: gridHeight(rows.length, 6) }}>
                <EditableTable<RevisionRow>
                  label={t('rev.list.label', { tag: equipment.tag })}
                  columns={cols}
                  rows={rows}
                  getRowId={(r) => r.id}
                />
              </div>
            ) : (
              <p className={styles.empty}>{t('rev.list.empty')}</p>
            )}
            <PrintControls rows={rows} equipmentId={equipmentId} />
          </section>
          <CompareSection equipment={equipment} rows={rows} f={f} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

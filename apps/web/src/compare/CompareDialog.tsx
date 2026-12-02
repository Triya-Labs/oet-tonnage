// Compare packages (PRD §18 "Diff view", ADR-0094): two package files, or the open project against a package,
// equipment by equipment. Per-bucket weight deltas, equipment tinted by status, the changed lines of any
// equipment and the cost delta when both sides carry a rate card. Every number is the kernel's
// (`diffPackages`); this file reads files, picks sides and formats.
import type { PackageCompare, ProjectEquipmentDiff } from '@oet/tonnage-core';
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { computedColumn, EditableTable, type Column } from '../components/table';
import { loadEnvironment, type LoadedEnvironment } from '../datasets/environment';
import { Dialog } from '../package/Dialog';
import dialogStyles from '../package/Dialog.module.css';
import { selectDoc, useProjectStore } from '../store/project';
import {
  comparePackages,
  equipmentRows,
  projectSource,
  statusCounts,
  type CompareResult,
  type EquipmentRow,
  type PackageSource,
} from './actions';
import { EquipmentDiffTables } from './DiffTables';
import { costColumns, gridHeight, projectCostRows, weightColumns, weightRows } from './diffRows';
import { signed, signedMoney, type Fmt } from './format';
import styles from './Compare.module.css';

type SideKind = 'open' | 'file';
type Side = 'a' | 'b';

const SIDE_KEY = { a: 'compare.sideFrom', b: 'compare.sideTo' } as const;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const when = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso : dateFormat.format(ms);
};

function equipmentColumns(f: Fmt, currency: string | undefined): Column<EquipmentRow>[] {
  const start = (c: Column<EquipmentRow>): Column<EquipmentRow> => ({ ...c, align: 'start' });
  const cols: Column<EquipmentRow>[] = [
    start(
      computedColumn<EquipmentRow>({
        id: 'status',
        header: t('compare.col.status'),
        width: 96,
        get: (r) => t(`compare.status.${r.status}`),
        basis: () => undefined,
      }),
    ),
    start(
      computedColumn<EquipmentRow>({
        id: 'tag',
        header: t('compare.col.tag'),
        width: 140,
        get: (r) => r.tag,
        basis: () => undefined,
      }),
    ),
    computedColumn<EquipmentRow>({
      id: 'qty',
      header: t('compare.col.qty'),
      width: 80,
      get: (r) => r.qty,
      basis: () => undefined,
    }),
    computedColumn<EquipmentRow>({
      id: 'fabrication',
      header: t('compare.col.fabrication'),
      width: 148,
      get: (r) => signed(r.fabricationKg, 'summaryMass', f),
      basis: (r) => `${t('rev.col.modelled')}: ${signed(r.fabricationModelledKg, 'summaryMass', f)}`,
    }),
    computedColumn<EquipmentRow>({
      id: 'operating',
      header: t('compare.col.operating'),
      width: 148,
      get: (r) => signed(r.operatingKg, 'summaryMass', f),
      basis: () => undefined,
    }),
  ];
  if (currency !== undefined) {
    cols.push(
      computedColumn<EquipmentRow>({
        id: 'cost',
        header: t('compare.col.costDelta'),
        width: 140,
        get: (r) => (r.costDelta === undefined ? '—' : signedMoney(r.costDelta, currency)),
        basis: () => t('compare.estimate'),
      }),
    );
  }
  return cols;
}

function SourcePicker({
  side,
  kind,
  onKind,
  file,
  onFile,
  openName,
}: {
  side: Side;
  kind: SideKind;
  onKind: (k: SideKind) => void;
  file: File | null;
  onFile: (f: File | null) => void;
  openName: string | null;
}) {
  const selectId = useId();
  const fileId = useId();
  return (
    <fieldset className={styles.side}>
      <legend>{t(side === 'a' ? 'compare.from' : 'compare.to')}</legend>
      <div className={dialogStyles.field}>
        <label htmlFor={selectId}>{t('compare.source')}</label>
        <select
          id={selectId}
          className={styles.select}
          value={kind}
          onChange={(e) => onKind(e.target.value as SideKind)}
        >
          {openName !== null && <option value="open">{t('compare.source.open', { name: openName })}</option>}
          <option value="file">{t('compare.source.file')}</option>
        </select>
      </div>
      {kind === 'file' && (
        <div className={dialogStyles.field}>
          <label htmlFor={fileId}>{t('compare.file')}</label>
          <input
            id={fileId}
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />
          {file && <span className={dialogStyles.hint}>{t('compare.fileChosen', { name: file.name })}</span>}
        </div>
      )}
    </fieldset>
  );
}

function sideLine(side: Side, c: PackageCompare, name: string, openProject: boolean): string {
  const label = t(SIDE_KEY[side]);
  if (openProject) return t('compare.sideOpen', { side: label, name });
  const s = c[side];
  return t('compare.sideLine', {
    side: label,
    name,
    kind: t(`compare.kind.${s.kind}`),
    equipment: s.project.equipment.length,
    sender:
      [s.manifest.sender.name, s.manifest.sender.company].filter(Boolean).join(', ') || t('compare.noSender'),
    date: when(s.manifest.exportedAt),
  });
}

function Results({
  result,
  openSides,
  f,
}: {
  result: Extract<CompareResult, { ok: true }>;
  openSides: { a: boolean; b: boolean };
  f: Fmt;
}) {
  const { compare } = result;
  const diff = compare.diff;
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const detailId = useId();
  const unchangedId = useId();
  const from = result.names.a;
  const to = result.names.b;
  const counts = statusCounts(diff);
  const currency = diff.cost?.currency;
  const rows = useMemo(() => equipmentRows(compare, showUnchanged), [compare, showUnchanged]);
  const cols = useMemo(() => equipmentColumns(f, currency), [f, currency]);
  const totalRows = useMemo(
    () => weightRows(diff.totals, from, to, f, 'compare.totals'),
    [diff, from, to, f],
  );
  const totalCols = useMemo(() => weightColumns(f), [f]);
  const costRows = useMemo(
    () => (diff.cost ? projectCostRows(diff.cost, from, to) : []),
    [diff.cost, from, to],
  );
  const costCols = useMemo(() => costColumns(currency ?? ''), [currency]);
  // The equipment shown below: the pick, else the first that changed.
  const detailRows = diff.equipment.filter((e) => e.status !== 'unchanged');
  const detail: ProjectEquipmentDiff | undefined =
    diff.equipment.find((e) => e.equipmentId === picked) ?? detailRows[0];
  const tagOf = (id: string) =>
    rows.find((r) => r.id === id)?.tag ??
    compare.b.project.equipment.find((e) => e.id === id)?.tag ??
    compare.a.project.equipment.find((e) => e.id === id)?.tag ??
    id;
  const notes = [
    ...(compare.scope.outOfScope.length > 0
      ? [t('compare.outOfScope', { n: compare.scope.outOfScope.length })]
      : []),
    ...diff.diagnostics.map((d) => d.message),
    ...(['a', 'b'] as const).flatMap((s) =>
      result.tampered[s] ? [t('compare.tampered', { side: t(SIDE_KEY[s]) })] : [],
    ),
    ...result.notes
      .filter((n) => !['package.hash-mismatch', 'snapshot.hash-mismatch'].includes(n.diagnostic.code))
      .map((n) => `${t(SIDE_KEY[n.side])}: ${n.diagnostic.message}`),
    ...compare.a.diagnostics
      .concat(compare.b.diagnostics)
      .filter((d) => d.severity === 'warning')
      .map((d) => d.message),
  ];
  return (
    <div className={styles.section} data-testid="compare-result">
      <p className={styles.muted}>{sideLine('a', compare, from, openSides.a)}</p>
      <p className={styles.muted}>{sideLine('b', compare, to, openSides.b)}</p>
      {notes.length > 0 && (
        <ul className={styles.notes} aria-label={t('compare.landing')}>
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <p className={styles.summary} role="status">
        {t('compare.counts', counts)}
      </p>
      <div className={styles.compareGrids}>
        <div className={styles.gridBox} style={{ height: gridHeight(totalRows.length, 5) }}>
          <EditableTable
            label={t('compare.totals', { from, to })}
            columns={totalCols}
            rows={totalRows}
            getRowId={(r) => r.id}
          />
        </div>
        {diff.cost && (
          <div className={styles.gridBox} style={{ height: gridHeight(costRows.length, 3) }}>
            <EditableTable
              label={t('compare.projectCost.title', { from, to })}
              columns={costCols}
              rows={costRows}
              getRowId={(r) => r.id}
            />
          </div>
        )}
      </div>
      <section className={styles.section}>
        <label className={styles.check} htmlFor={unchangedId}>
          <input
            id={unchangedId}
            type="checkbox"
            checked={showUnchanged}
            onChange={(e) => setShowUnchanged(e.target.checked)}
          />
          {t('compare.showUnchanged')}
        </label>
        {rows.length > 0 ? (
          <div className={styles.gridBox} style={{ height: gridHeight(rows.length, 8) }}>
            <EditableTable<EquipmentRow>
              label={t('compare.equipment', { from, to })}
              columns={cols}
              rows={rows}
              getRowId={(r) => r.id}
              rowTone={(r) => (r.status === 'unchanged' ? undefined : r.status)}
            />
          </div>
        ) : (
          <p className={styles.empty}>
            {diff.equipment.length === 0 ? t('compare.noEquipment') : t('compare.allUnchanged')}
          </p>
        )}
      </section>
      {detail && (
        <section className={styles.section} aria-label={t('compare.detail')}>
          <div className={styles.options}>
            <label htmlFor={detailId} className={styles.heading}>
              {t('compare.detail')}
            </label>
            <select
              id={detailId}
              className={styles.select}
              value={detail.equipmentId}
              onChange={(e) => setPicked(e.target.value)}
            >
              {diff.equipment.map((e) => (
                <option key={e.equipmentId} value={e.equipmentId}>
                  {tagOf(e.equipmentId)} · {t(`compare.status.${e.status}`)}
                </option>
              ))}
            </select>
          </div>
          {detail.status === 'added' || detail.status === 'removed' ? (
            <p className={styles.muted}>
              {t('compare.onlyFrom', {
                tag: tagOf(detail.equipmentId),
                side: detail.status === 'added' ? to : from,
              })}
            </p>
          ) : null}
          <EquipmentDiffTables
            diff={{
              equipmentId: detail.equipmentId,
              weights: detail.weights,
              lines: detail.diff?.lines ?? [],
              counts: detail.diff?.counts ?? { added: 0, removed: 0, changed: 0, unchanged: 0 },
            }}
            cost={detail.cost}
            from={from}
            to={to}
            f={f}
            weightsKey="compare.weightsQty"
            showLines={detail.diff !== undefined}
            summary={
              detail.diff ? (
                <p className={styles.summary}>{t('rev.compare.lines', detail.diff.counts)}</p>
              ) : null
            }
          />
        </section>
      )}
    </div>
  );
}

export function CompareDialog({
  onClose,
  loadEnv = loadEnvironment,
}: {
  onClose: () => void;
  /** Evaluation environment (tests inject one); defaults to the app's datasets. */
  loadEnv?: () => Promise<LoadedEnvironment>;
}) {
  const doc = useProjectStore(selectDoc);
  const [kinds, setKinds] = useState<Record<Side, SideKind>>({ a: 'file', b: doc ? 'open' : 'file' });
  const [files, setFiles] = useState<Record<Side, File | null>>({ a: null, b: null });
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<CompareResult, { ok: true }> | null>(null);
  const [openSides, setOpenSides] = useState({ a: false, b: false });
  const allId = useId();

  const ready = (['a', 'b'] as const).every((s) => kinds[s] === 'open' || files[s] !== null);
  const f: Fmt = { system: doc?.unitSystem ?? 'metric', rounding: doc?.settings.rounding };

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const { env } = await loadEnv();
      const sources = {} as Record<Side, PackageSource>;
      for (const s of ['a', 'b'] as const) {
        if (kinds[s] === 'open') {
          const current = selectDoc(useProjectStore.getState());
          if (!current) throw new Error('No project is open.');
          const src = await projectSource(current, env, Date.now());
          if ('error' in src) throw new Error(src.error);
          sources[s] = src;
        } else {
          const file = files[s]!;
          sources[s] = {
            name: file.name.replace(/\.tonnage\.zip$|\.zip$/i, ''),
            bytes: new Uint8Array(await file.arrayBuffer()),
          };
        }
      }
      const r = comparePackages(sources.a, sources.b, { env, scope: all ? 'all' : 'auto' });
      if (!r.ok) {
        setError(
          r.side
            ? t('compare.unreadable', { side: t(SIDE_KEY[r.side]), reason: r.message })
            : t('compare.failed', { reason: r.message }),
        );
        return;
      }
      setOpenSides({ a: kinds.a === 'open', b: kinds.b === 'open' });
      setResult(r);
    } catch (e) {
      setError(t('compare.failed', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={t('compare.title')}
      onClose={onClose}
      testId="compare-dialog"
      size="wide"
      footer={
        <>
          {!ready && <span className={dialogStyles.footerNote}>{t('compare.needBoth')}</span>}
          <button type="button" className={dialogStyles.secondary} onClick={onClose}>
            {t('compare.close')}
          </button>
          <button
            type="button"
            className={dialogStyles.primary}
            // Not `disabled` while busy: a disabled button drops focus out of the dialog.
            disabled={!ready}
            aria-busy={busy || undefined}
            onClick={() => {
              if (!busy) void run();
            }}
          >
            {busy ? t('compare.busy') : t('compare.run')}
          </button>
        </>
      }
    >
      <p className={styles.muted}>{t('compare.intro')}</p>
      <div className={styles.sides}>
        {(['a', 'b'] as const).map((s) => (
          <SourcePicker
            key={s}
            side={s}
            kind={kinds[s]}
            onKind={(k) => setKinds((x) => ({ ...x, [s]: k }))}
            file={files[s]}
            onFile={(file) => setFiles((x) => ({ ...x, [s]: file }))}
            openName={doc?.name ?? null}
          />
        ))}
      </div>
      <div className={styles.options}>
        <label className={styles.check} htmlFor={allId}>
          <input id={allId} type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          {t('compare.scopeAll')}
        </label>
        <span className={dialogStyles.hint}>{t('compare.scopeAllHint')}</span>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {result && <Results result={result} openSides={openSides} f={f} />}
    </Dialog>
  );
}

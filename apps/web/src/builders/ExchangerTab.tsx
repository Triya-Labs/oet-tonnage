// Exchanger tab (PRD §9, ADR-0058): the TEMA selector, the tube layout preview and the tables of a shell-and-tube
// exchanger's tubes, tubesheets, baffles and bundle hardware in the shared EditableTable. Rows are views of the
// body's own objects (see exchanger.ts); every table action is one store edit (one undo step). Tube count,
// layout and diagnostics are the kernel's; nothing here computes a weight.
import {
  temaConfig,
  temaTubesheetTypes,
  parseTema,
  type Equipment,
  type EquipmentResult,
  type ExchangerBody,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { specChoices } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import {
  BAFFLES_ROW_ID,
  DEFAULT_TUBESHEET_THICKNESS_MM,
  TEMA_LETTERS,
  applyTemaDefaults,
  bafflesColumns,
  bafflesOf,
  bafflesRow,
  bodyDiagnostics,
  exchangerBody,
  hardwareColumns,
  hardwareRows,
  newTubesheet,
  seedHardware,
  temaOptions,
  temaSummary,
  tubeEstimate,
  tubesColumns,
  tubesOf,
  tubesRow,
  tubesheetColumns,
  tubesheetRows,
  tubesheetsOf,
  withHardwareRow,
  type BafflesRow,
  type HardwareRow,
  type TemaPosition,
  type TubesRow,
  type TubesheetRow,
} from './exchanger';
import styles from './ExchangerTab.module.css';
import { TubesheetPreview } from './TubesheetPreview';

const editKey = (name: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `exchanger:${name}:${c.rowId}:${c.columnId}` : undefined;

/** Header (40 px) + dense rows (28 px) + the status line, so each table is as tall as its rows. */
const tableHeight = (rows: number, room: number) => 40 + rows * 28 + 36 + room;

function Section({
  id,
  title,
  hint,
  height,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  height: number;
  children: React.ReactNode;
}) {
  return (
    <section className={styles.section} aria-labelledby={`exchanger-${id}`}>
      <h2 id={`exchanger-${id}`} className={styles.heading}>
        {title}
      </h2>
      <p className={styles.hint}>{hint}</p>
      <div className={styles.table} style={{ height }}>
        {children}
      </div>
    </section>
  );
}

function TemaSelect({
  position,
  value,
  onChange,
}: {
  position: TemaPosition;
  value: string;
  onChange: (letter: string) => void;
}) {
  const known = TEMA_LETTERS[position].includes(value.trim().toUpperCase());
  return (
    <label className={styles.letter}>
      <span className={styles.letterLabel}>{t(`exchanger.tema.${position}`)}</span>
      <select
        className={styles.select}
        value={value}
        aria-invalid={known ? undefined : true}
        onChange={(e) => onChange(e.target.value)}
      >
        {!known && <option value={value}>{value === '' ? '—' : value}</option>}
        {temaOptions(position).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ExchangerTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const edit = useProjectStore((s) => s.editEquipment);
  const env = useEvaluationStore((s) => s.env);
  const body = exchangerBody(equipment);
  const id = equipment.id;
  const [confirming, setConfirming] = useState(false);
  const [applyMessage, setApplyMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const confirmId = useId();

  const editBody = (recipe: (b: ExchangerBody) => ExchangerBody, key?: string) =>
    edit(id, (eq) => (eq.body.kind === 'exchanger' ? { ...eq, body: recipe(eq.body) } : eq), key);

  const specs = useMemo(() => specChoices(env, doc.scoped.specs), [env, doc.scoped.specs]);
  const plateSpecs = useMemo(() => specs.filter((s) => s.form === 'plate' || s.form === 'forging'), [specs]);
  const tubeSpecs = useMemo(() => specs.filter((s) => s.form === 'tube'), [specs]);
  const nameOf = (specId: string | undefined) => specs.find((s) => s.id === specId)?.name ?? specId;
  const plateDefault = nameOf(equipment.formDefaultsOverride?.plate ?? doc.settings.formDefaults.plate);
  const tubeDefault = nameOf(equipment.formDefaultsOverride?.tube ?? doc.settings.formDefaults.tube);

  const partVersion = useMemo(() => {
    const versions = new Map((env?.parts?.builtin ?? []).map((p) => [p.id, p.version]));
    return (partId: string) => versions.get(partId);
  }, [env]);

  // The layout is recomputed for the deferred body, so typing in a cell never waits for it.
  const deferred = useDeferredValue(body);
  const estimate = useMemo(() => (deferred ? tubeEstimate(env, doc, deferred) : null), [env, doc, deferred]);

  const diagnostics = useMemo(() => result?.diagnostics ?? [], [result]);
  const tubesKernel = useMemo(() => bodyDiagnostics(diagnostics, 'tubes').byField, [diagnostics]);
  const sheetsKernel = useMemo(() => bodyDiagnostics(diagnostics, 'tubesheets').byField, [diagnostics]);
  const bafflesKernel = useMemo(() => bodyDiagnostics(diagnostics, 'baffles').byField, [diagnostics]);
  const hardwareKernel = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of diagnostics) {
      if (d.severity === 'info') continue;
      const hit = /^body\.(tieRods|partitionPlates|impingement|longitudinalBaffle)(?:\.(\w+))?$/.exec(
        d.path ?? '',
      );
      if (hit && hit[2] && !m.has(`${hit[1]}:${hit[2]}`)) m.set(`${hit[1]}:${hit[2]}`, d.message);
    }
    return m;
  }, [diagnostics]);
  const checks = useMemo(
    () =>
      [
        ...new Set(
          diagnostics
            .filter((d) => d.severity !== 'info' && /^(tema|exchanger)\./.test(d.code))
            .map((d) => d.message),
        ),
      ].slice(0, 6),
    [diagnostics],
  );

  const common = { unitSystem: doc.unitSystem, rounding: doc.settings.rounding };
  const est = estimate?.ok
    ? {
        countEstimated: estimate.value.countEstimated,
        holesEstimated: estimate.value.holesEstimated,
        note: estimate.value.note,
      }
    : null;
  const tubesCols = useMemo(
    () =>
      tubesColumns({
        ...common,
        tubeSpecs,
        formDefaultName: tubeDefault,
        estimate: est,
        kernel: tubesKernel,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, tubeSpecs, tubeDefault, estimate, tubesKernel],
  );
  const sheetCols = useMemo(
    () =>
      tubesheetColumns({ ...common, specs: plateSpecs, formDefaultName: plateDefault, kernel: sheetsKernel }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, plateSpecs, plateDefault, sheetsKernel],
  );
  const baffleCols = useMemo(
    () =>
      bafflesColumns({ ...common, specs: plateSpecs, formDefaultName: plateDefault, kernel: bafflesKernel }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, plateSpecs, plateDefault, bafflesKernel],
  );
  const hardwareCols = useMemo(
    () => hardwareColumns({ ...common, kernel: hardwareKernel }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, hardwareKernel],
  );

  if (!body) return <p className={styles.hint}>{t('exchanger.notExchanger')}</p>;

  const config = temaConfig(body.tema);
  const summary = temaSummary(body.tema);
  const rear = parseTema(body.tema).rear;
  const expected = rear ? temaTubesheetTypes(rear).join(' + ') : '—';
  const tubes = tubesRow(body.tubes);
  const sheets = tubesheetRows(body.tubesheets);
  const baffles = [bafflesRow(body.baffles)];
  const hardware = hardwareRows(body);

  const apply = () => {
    const r = applyTemaDefaults(body, newId, partVersion);
    setConfirming(false);
    if (!r.ok) {
      setApplyMessage({ ok: false, text: r.message });
      return;
    }
    editBody(() => r.body);
    setApplyMessage({
      ok: true,
      text: tf('exchanger.apply.done', { count: r.body.elements.length, sheets: r.body.tubesheets.length }),
    });
  };

  return (
    <div className={styles.root}>
      <p className={styles.intro}>{t('exchanger.intro')}</p>

      <div className={styles.top}>
        <section className={styles.tema} aria-labelledby="exchanger-tema">
          <h2 id="exchanger-tema" className={styles.heading}>
            {t('exchanger.tema.title')}
            {config && (
              <span className={styles.designation} data-testid="tema-designation">
                {tf('exchanger.tema.designation', { designation: config.designation })}
              </span>
            )}
          </h2>
          <div className={styles.letters}>
            {(['front', 'shell', 'rear'] as const).map((pos) => (
              <TemaSelect
                key={pos}
                position={pos}
                value={body.tema[pos]}
                onChange={(letter) =>
                  editBody((b) => ({ ...b, tema: { ...b.tema, [pos]: letter } }), `tema:${pos}`)
                }
              />
            ))}
          </div>
          {summary ? (
            <ul className={styles.summary}>
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.hint}>{t('exchanger.tema.unknown')}</p>
          )}
          <p className={styles.hint}>{t('exchanger.tema.hint')}</p>
          <div className={styles.actions}>
            {confirming ? (
              <div role="group" aria-labelledby={confirmId} className={styles.confirm}>
                <span id={confirmId}>{t('exchanger.apply.confirm')}</span>
                <button type="button" className={`${styles.button} ${styles.primary}`} onClick={apply}>
                  {t('exchanger.apply.replace')}
                </button>
                <button type="button" className={styles.button} onClick={() => setConfirming(false)}>
                  {t('exchanger.apply.cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.button}
                title={t('exchanger.apply.title')}
                onClick={() => {
                  setApplyMessage(null);
                  setConfirming(true);
                }}
              >
                {t('exchanger.apply')}
              </button>
            )}
          </div>
          {applyMessage && (
            <p
              className={styles.applyMessage}
              role={applyMessage.ok ? 'status' : 'alert'}
              data-ok={applyMessage.ok}
            >
              {applyMessage.text}
            </p>
          )}
          {checks.length > 0 && (
            <ul className={styles.checks} aria-label={t('exchanger.checks')}>
              {checks.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </section>
        <section className={styles.preview} aria-labelledby="exchanger-preview">
          <h2 id="exchanger-preview" className={styles.heading}>
            {t('exchanger.preview.title')}
          </h2>
          <TubesheetPreview estimate={estimate} body={deferred ?? body} unitSystem={doc.unitSystem} />
        </section>
      </div>

      <Section
        id="tubes"
        title={t('exchanger.tubes.title')}
        hint={t('exchanger.tubes.hint')}
        height={tableHeight(1, 130)}
      >
        <EditableTable<TubesRow>
          fixedRows
          label={t('exchanger.tubes.label')}
          columns={tubesCols}
          rows={[tubes]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody(
              (b) => ({ ...b, tubes: tubesOf(rows[0] ?? tubesRow(b.tubes)) }),
              editKey('tubes', change),
            )
          }
        />
      </Section>

      <Section
        id="sheets"
        title={t('exchanger.sheets.title')}
        hint={tf('exchanger.sheets.hint', { expected })}
        height={tableHeight(Math.max(sheets.length, 1) + 1, 110)}
      >
        <EditableTable<TubesheetRow>
          label={t('exchanger.sheets.label')}
          columns={sheetCols}
          rows={sheets}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => ({ ...b, tubesheets: tubesheetsOf(rows) }), editKey('sheets', change))
          }
          createRow={() => ({
            id: 'ts-new',
            ...newTubesheet(
              rear ? (temaTubesheetTypes(rear)[sheets.length] ?? 'stationary') : 'stationary',
              body.tubesheets.at(-1)?.thickness ?? DEFAULT_TUBESHEET_THICKNESS_MM,
            ),
          })}
          duplicateRow={(r) => ({ ...r, id: 'ts-new' })}
          emptyHint={t('exchanger.sheets.empty')}
        />
      </Section>

      <Section
        id="baffles"
        title={t('exchanger.baffles.title')}
        hint={t('exchanger.baffles.hint')}
        height={tableHeight(1, 130)}
      >
        <EditableTable<BafflesRow>
          fixedRows
          label={t('exchanger.baffles.label')}
          columns={baffleCols}
          rows={baffles}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody(
              (b) => ({ ...b, baffles: bafflesOf(rows[0] ?? bafflesRow(b.baffles)) }),
              editKey(BAFFLES_ROW_ID, change),
            )
          }
        />
      </Section>

      <Section
        id="hardware"
        title={t('exchanger.hardware.title')}
        hint={t('exchanger.hardware.hint')}
        height={tableHeight(hardware.length, 0)}
      >
        <EditableTable<HardwareRow>
          fixedRows
          label={t('exchanger.hardware.label')}
          columns={hardwareCols}
          rows={hardware}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody(
              (b) => {
                let next = b;
                for (const row of rows) {
                  const before = hardware.find((h) => h.id === row.id);
                  if (!before || JSON.stringify(before) === JSON.stringify(row)) continue;
                  // Ticking Fitted seeds the sizes from the shell and tubes; later edits then apply to them.
                  next =
                    row.fitted && !before.fitted
                      ? seedHardware(next, row.id, partVersion)
                      : withHardwareRow(next, row, partVersion);
                }
                return next;
              },
              editKey('hardware', change),
            )
          }
        />
      </Section>
    </div>
  );
}

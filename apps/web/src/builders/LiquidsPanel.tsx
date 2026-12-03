// Liquids, hydrotest and displacement (PRD §6, §8.3; ADR-0035): three small tables under the Elements table.
// Every table action is one store edit (one undo step). Volumes, masses and level ranges are the kernel's.
import {
  bodyCompartment,
  display,
  resolveSettings,
  unitLabel,
  type Equipment,
  type EquipmentResult,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import { datasetResolverFor } from './exchanger';
import {
  HYDROTEST_ID,
  WHOLE,
  displacerColumns,
  displacerRows,
  hydrotestColumns,
  hydrotestDiagnostics,
  liquidColumns,
  liquidDiagnostics,
  levelRangeText,
  liquidLines,
  adoptId,
  newLiquid,
  specId,
  scopeOptions,
  testWaterLines,
  toHydrotest,
  toHydrotestRow,
  toRow,
  toSpec,
  type HydrotestRow,
  type LiquidRow,
} from './liquids';
import styles from './LiquidsPanel.module.css';

const changeKey = (prefix: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `${prefix}:${c.rowId}:${c.columnId}` : undefined;

export function LiquidsPanel({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const update = useProjectStore((s) => s.updateEquipment);
  const { unitSystem } = doc;
  const rounding = doc.settings.rounding;

  // Row ids are UI-only (the model's LiquidSpec has none): one per spec object, so undo restores them.
  const liquids = equipment.liquids;
  const rows = useMemo<LiquidRow[]>(() => liquids.map((spec) => toRow(spec, specId(spec, newId))), [liquids]);

  const settings = useMemo(
    () => resolveSettings(doc.settings, equipment.settingsOverride),
    [doc.settings, equipment.settingsOverride],
  );
  // The tube side of an exchanger needs the tube count, so the kernel gets the dataset resolver (null while loading).
  const env = useEvaluationStore((s) => s.env);
  const datasets = useMemo(() => datasetResolverFor(env, doc), [env, doc]);
  const isExchanger = equipment.body.kind === 'exchanger';
  // A silo stores a bulk material through the same liquids model (ADR-0084): only the wording changes.
  const stored = equipment.type === 'silo';
  // A hairpin's sides are its piping runs (ADR-0087): shell and tube like an exchanger, no element scopes.
  const isHairpin = equipment.type === 'hairpin' && equipment.body.kind === 'vessel';
  const sided = isExchanger || isHairpin;
  const compartment = (scope: string, side?: 'shell' | 'tube') =>
    bodyCompartment(
      equipment,
      settings,
      isHairpin
        ? { side: side ?? 'shell' }
        : isExchanger && side === 'tube'
          ? { side }
          : scope === WHOLE
            ? {}
            : { elementId: scope },
      datasets,
    );
  const whole = useMemo(
    () => bodyCompartment(equipment, settings, {}, isHairpin ? datasets : undefined),
    [equipment, settings, isHairpin, datasets],
  );
  const tubeSide = useMemo(
    () => (sided ? bodyCompartment(equipment, settings, { side: 'tube' }, datasets) : undefined),
    [sided, equipment, settings, datasets],
  );

  const lines = useMemo(() => {
    const byIndex = liquidLines(result, equipment.id);
    const m = new Map<string, NonNullable<ReturnType<typeof byIndex.get>>>();
    byIndex.forEach((l, i) => {
      const row = rows[i];
      if (row) m.set(row.id, l);
    });
    return m;
  }, [result, equipment.id, rows]);
  const kernel = useMemo(() => {
    const byIndex = liquidDiagnostics(result?.diagnostics ?? []);
    const m = new Map<string, Map<string, string>>();
    byIndex.forEach((f, i) => {
      const row = rows[i];
      if (row) m.set(row.id, f);
    });
    return m;
  }, [result, rows]);

  const scopes = useMemo(() => {
    const body = equipment.body;
    return scopeOptions(body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : []);
  }, [equipment.body]);
  const columns = useMemo(
    () =>
      liquidColumns({
        unitSystem,
        rounding,
        scopes,
        exchanger: sided,
        stored,
        compartment,
        lines,
        kernel,
      }),
    // `compartment` closes over equipment and settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [unitSystem, rounding, scopes, equipment, settings, lines, kernel, datasets, stored],
  );

  const water = useMemo(() => testWaterLines(result, equipment.id), [result, equipment.id]);
  const hydroRows = useMemo<HydrotestRow[]>(
    () => [toHydrotestRow(equipment.hydrotest)],
    [equipment.hydrotest],
  );
  const rangeText = levelRangeText(whole, unitSystem, rounding);
  const hydroKernel = useMemo(() => hydrotestDiagnostics(result?.diagnostics ?? []), [result]);
  const hydroColumns = useMemo(
    () =>
      hydrotestColumns({
        unitSystem,
        rounding,
        densityInForce: equipment.hydrotest.densityOverride ?? settings.testWaterDensity,
        shop: water.shop,
        site: water.site,
        rangeText,
        kernel: hydroKernel,
      }),
    [
      unitSystem,
      rounding,
      equipment.hydrotest.densityOverride,
      settings.testWaterDensity,
      water,
      rangeText,
      hydroKernel,
    ],
  );

  const displacers = useMemo(() => displacerRows(result), [result]);
  const displacerCols = useMemo(() => displacerColumns({ unitSystem, rounding }), [unitSystem, rounding]);

  return (
    <section
      className={styles.root}
      aria-label={t(stored ? 'template.silo.liquids.title' : 'liquids.title')}
      data-testid="liquids-panel"
    >
      <h2 className={styles.title}>{t(stored ? 'template.silo.liquids.title' : 'liquids.title')}</h2>
      {whole && (
        <p className={styles.summary} data-testid="liquids-full-volume">
          {t(sided ? 'liquids.fullVolumeShell' : 'liquids.fullVolume')}:{' '}
          <span className="num">
            {display(whole.fullVolumeM3, 'volume', unitSystem, { rounding }).text}{' '}
            {unitLabel('volume', unitSystem)}
          </span>
          {sided && (
            <>
              {' · '}
              {t('liquids.fullVolumeTube')}:{' '}
              <span className="num" data-testid="liquids-full-volume-tube">
                {tubeSide
                  ? `${display(tubeSide.fullVolumeM3, 'volume', unitSystem, { rounding }).text} ${unitLabel('volume', unitSystem)}`
                  : '—'}
              </span>
            </>
          )}
        </p>
      )}
      <div className={styles.block}>
        <h3 className={styles.sub}>{t(stored ? 'template.silo.liquids.operating' : 'liquids.operating')}</h3>
        <div className={styles.tableBox}>
          <EditableTable<LiquidRow>
            label={t(stored ? 'template.silo.liquids.operatingLabel' : 'liquids.operatingLabel')}
            columns={columns}
            rows={rows}
            getRowId={(r) => r.id}
            onChange={(next, change) => {
              const specs = next.map(toSpec);
              specs.forEach((spec, i) => adoptId(spec, next[i]!.id));
              update(equipment.id, { liquids: specs }, changeKey('liquids', change));
            }}
            createRow={() => newLiquid(newId(), rows)}
            duplicateRow={(r) => ({ ...r, id: newId() })}
            emptyHint={t(stored ? 'template.silo.liquids.operatingEmpty' : 'liquids.operatingEmpty')}
          />
        </div>
      </div>
      <div className={styles.block}>
        <h3 className={styles.sub}>{t('liquids.hydrotest')}</h3>
        <div className={styles.tableBox} style={{ minHeight: 124, maxHeight: 124 }}>
          <EditableTable<HydrotestRow>
            label={t('liquids.hydrotestLabel')}
            columns={hydroColumns}
            rows={hydroRows}
            getRowId={() => HYDROTEST_ID}
            onChange={(next, change) => {
              const row = next[0];
              if (!row) return; // the hydrotest row cannot be deleted
              update(equipment.id, { hydrotest: toHydrotest(row) }, changeKey('hydrotest', change));
            }}
          />
        </div>
      </div>
      <div className={styles.block}>
        <h3 className={styles.sub}>{t('liquids.displacement')}</h3>
        <div className={styles.tableBox}>
          <EditableTable
            label={t('liquids.displacementLabel')}
            columns={displacerCols}
            rows={displacers}
            getRowId={(r) => r.id}
            onChange={() => undefined} // read-only: no column has a setter
            emptyHint={t('liquids.displacementEmpty')}
          />
        </div>
        <p className={styles.hint}>{t('liquids.displacementHint')}</p>
      </div>
    </section>
  );
}

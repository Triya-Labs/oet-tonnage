// Rate card editor (PRD §16, ADR-0091): the project's `settings.rateCard` as three tables (material rates, fabrication
// rates, lump sums and percentages), the empty template, a free currency label and CSV paste. A section of the equipment
// Settings tab like the S table, and project-wide. It writes `setRateCard` only; costs are the kernel's.
import {
  materialCatalogFromDataset,
  type MaterialForm,
  type ProjectDoc,
  type RateCard,
} from '@oet/tonnage-core';
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { specChoices } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import {
  RATE_BLOCKS,
  csvHeader,
  emptyRateCard,
  extraColumns,
  extraRows,
  fabricationColumns,
  fabricationRows,
  familyOptions,
  materialColumns,
  materialRows,
  parseRateCsv,
  rateCount,
  specOptions,
  withBlock,
  withExtras,
  withFabrication,
  withMaterial,
  type ExtraRateRow,
  type FabricationRateRow,
  type MaterialRateRow,
  type RateBlock,
  type SpecChoice,
} from './rateCard';
import styles from './SettingsTab.module.css';

const ROW_H = 28;
const height = (rows: number) => 40 + Math.max(rows, 1) * ROW_H + 72 + 60;

const editKey = (name: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `${name}:${c.rowId}:${c.columnId}` : undefined;

export function RateCardSection({ doc }: { doc: ProjectDoc }) {
  const env = useEvaluationStore((s) => s.env);
  const setCard = useProjectStore((s) => s.setRateCard);
  const card = doc.settings.rateCard;
  const [currency, setCurrency] = useState('');
  const [needCurrency, setNeedCurrency] = useState(false);
  const currencyId = useId();

  const families = useMemo(() => {
    const list = env?.datasets ? materialCatalogFromDataset(env.datasets).catalog.families : [];
    // Families the card names that the dataset lacks stay selectable (an old card, another pack).
    const used = card ? [...card.material, ...card.fabrication].map((r) => r.familyId) : [];
    return familyOptions(list, used);
  }, [env, card]);
  const specs = useMemo(() => specChoices(env, doc.scoped.specs), [env, doc.scoped.specs]);
  const specInfo = useMemo(
    () =>
      new Map<string, SpecChoice>(
        specs.map((s) => [s.id, { id: s.id, name: s.name, form: s.form, aliases: s.aliases }]),
      ),
    [specs],
  );
  const specOpts = useMemo(() => specOptions([...specInfo.values()]), [specInfo]);

  const cur = card?.currency ?? '';
  const matCols = useMemo(
    () => materialColumns({ currency: cur, families, specs: specOpts, specInfo }),
    [cur, families, specOpts, specInfo],
  );
  const fabCols = useMemo(() => fabricationColumns({ currency: cur, families }), [cur, families]);
  const extraCols = useMemo(() => extraColumns({ currency: cur }), [cur]);
  const mats = useMemo(() => (card ? materialRows(card) : []), [card]);
  const fabs = useMemo(() => (card ? fabricationRows(card) : []), [card]);
  const extras = useMemo(() => (card ? extraRows(card) : []), [card]);

  const create = () => {
    if (currency.trim() === '') {
      setNeedCurrency(true);
      return;
    }
    setCard(emptyRateCard(currency), 'create');
    setCurrency('');
    setNeedCurrency(false);
  };

  return (
    <section className={styles.section} aria-labelledby="settings-rates" data-testid="rate-card">
      <h2 id="settings-rates" className={styles.heading}>
        {t('rates.title')}
      </h2>
      <p className={styles.hint}>{t('rates.intro')}</p>
      {!card ? (
        <form
          className={styles.addRow}
          aria-label={t('rates.create')}
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <p className={styles.hint}>{t('rates.none')}</p>
          <div className={styles.addFields}>
            <label className={styles.inlineField} htmlFor={currencyId}>
              {t('rates.currency')}
              <input
                id={currencyId}
                type="text"
                value={currency}
                placeholder={t('rates.currencyPlaceholder')}
                aria-invalid={needCurrency ? true : undefined}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  setNeedCurrency(false);
                }}
              />
              {needCurrency && <span className={styles.fieldError}>{t('rates.createNeedsCurrency')}</span>}
            </label>
            <button type="submit" className={styles.addButton}>
              {t('rates.create')}
            </button>
          </div>
          <p className={styles.hint}>{t('rates.currencyHint')}</p>
        </form>
      ) : (
        <>
          <div className={styles.addFields}>
            <CurrencyField
              value={card.currency}
              onCommit={(v) => setCard({ ...card, currency: v }, 'currency')}
            />
            <button
              type="button"
              className={styles.addButton}
              onClick={() => setCard(undefined, 'remove')}
              title={t('rates.removeHint')}
            >
              {t('rates.remove')}
            </button>
          </div>
          <p className={styles.hint} role="status">
            {tf('rates.count', { n: rateCount(card) })} {t('rates.currencyHint')}
          </p>

          <h3 className={styles.subheading}>{t('rates.material.title')}</h3>
          <p className={styles.hint}>{t('rates.material.hint')}</p>
          <div className={styles.table} style={{ height: height(mats.length) }}>
            <EditableTable<MaterialRateRow>
              label={t('rates.material.table')}
              columns={matCols}
              rows={mats}
              getRowId={(r) => r.id}
              emptyHint={t('rates.material.empty')}
              createRow={() => ({
                id: `m${mats.length}`,
                familyId: families[0]?.value ?? '',
                form: 'plate' as MaterialForm,
                ratePerKg: 0,
              })}
              duplicateRow={(r) => ({ ...r, id: `m${mats.length}` })}
              onChange={(next, change) => setCard(withMaterial(card, next), editKey('material', change))}
            />
          </div>

          <h3 className={styles.subheading}>{t('rates.fabrication.title')}</h3>
          <p className={styles.hint}>{t('rates.fabrication.hint')}</p>
          <div className={styles.table} style={{ height: height(fabs.length) }}>
            <EditableTable<FabricationRateRow>
              label={t('rates.fabrication.table')}
              columns={fabCols}
              rows={fabs}
              getRowId={(r) => r.id}
              emptyHint={t('rates.fabrication.empty')}
              createRow={() => ({
                id: `f${fabs.length}`,
                equipmentClass: 'vessel-vertical',
                familyId: families[0]?.value ?? '',
                ratePerKg: 0,
              })}
              duplicateRow={(r) => ({ ...r, id: `f${fabs.length}` })}
              onChange={(next, change) =>
                setCard(withFabrication(card, next), editKey('fabrication', change))
              }
            />
          </div>

          <h3 className={styles.subheading}>{t('rates.extras.title')}</h3>
          <p className={styles.hint}>{t('rates.extras.hint')}</p>
          <div className={styles.table} style={{ height: height(extras.length) }}>
            <EditableTable<ExtraRateRow>
              label={t('rates.extras.table')}
              columns={extraCols}
              rows={extras}
              getRowId={(r) => r.id}
              emptyHint={t('rates.extras.empty')}
              createRow={() => ({ id: newId(), label: '', kind: 'lump', value: 0, scope: 'equipment' })}
              duplicateRow={(r) => ({ ...r, id: newId() })}
              onChange={(next, change) => setCard(withExtras(card, next), editKey('extras', change))}
            />
          </div>

          <CsvPaste
            card={card}
            ctx={{ families, specs: specOpts, specInfo }}
            onImport={(next, key) => setCard(next, key)}
          />
        </>
      )}
    </section>
  );
}

/** Currency label: valid text commits as typed (one undo step), an empty label is refused. */
function CurrencyField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const bad = draft.trim() === '';
  const id = useId();
  return (
    <label className={styles.inlineField} htmlFor={id}>
      {t('rates.currency')}
      <input
        id={id}
        type="text"
        value={draft}
        aria-invalid={bad ? true : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value.trim() !== '') onCommit(e.target.value.trim());
        }}
        onBlur={() => setDraft(value)}
      />
      {bad && <span className={styles.fieldError}>{t('rates.currencyRequired')}</span>}
    </label>
  );
}

function CsvPaste({
  card,
  ctx,
  onImport,
}: {
  card: RateCard;
  ctx: {
    families: ReturnType<typeof familyOptions>;
    specs: ReturnType<typeof specOptions>;
    specInfo: ReadonlyMap<string, SpecChoice>;
  };
  onImport: (card: RateCard, key: string) => void;
}) {
  const [block, setBlock] = useState<RateBlock>('material');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [imported, setImported] = useState<number | null>(null);
  const blockId = useId();
  const textId = useId();

  const run = (mode: 'append' | 'replace') => {
    const r = parseRateCsv(block, text, { ...ctx, newId });
    setErrors(r.errors);
    if (r.errors.length > 0) {
      setImported(null);
      return;
    }
    onImport(withBlock(card, block, r.rows, mode), `csv:${block}`);
    setImported(r.rows.length);
    setText('');
  };

  return (
    <form
      className={styles.addRow}
      aria-label={t('rates.csv.title')}
      onSubmit={(e) => {
        e.preventDefault();
        run('append');
      }}
    >
      <h3 className={styles.subheading}>{t('rates.csv.title')}</h3>
      <p className={styles.hint}>{tf('rates.csv.hint', { columns: csvHeader(block).join(', ') })}</p>
      <label className={styles.inlineField} htmlFor={blockId}>
        {t('rates.csv.block')}
        <select
          id={blockId}
          value={block}
          onChange={(e) => {
            setBlock(e.target.value as RateBlock);
            setErrors([]);
            setImported(null);
          }}
        >
          {RATE_BLOCKS.map((b) => (
            <option key={b} value={b}>
              {t(`rates.${b}.title`)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.inlineField} htmlFor={textId} style={{ maxWidth: 'none' }}>
        {t('rates.csv.text')}
        <textarea
          id={textId}
          className={styles.csvText}
          rows={5}
          value={text}
          spellCheck={false}
          placeholder={csvHeader(block).join(',')}
          onChange={(e) => {
            setText(e.target.value);
            setErrors([]);
            setImported(null);
          }}
        />
      </label>
      <div className={styles.addFields}>
        <button type="submit" className={styles.addButton} disabled={text.trim() === ''}>
          {t('rates.csv.append')}
        </button>
        <button
          type="button"
          className={styles.addButton}
          disabled={text.trim() === ''}
          onClick={() => run('replace')}
        >
          {t('rates.csv.replace')}
        </button>
      </div>
      <div role="status">
        {imported !== null && <p className={styles.hint}>{tf('rates.csv.imported', { n: imported })}</p>}
        {errors.length > 0 && (
          <>
            <p className={styles.fieldError}>{t('rates.csv.refused')}</p>
            <ul className={styles.fieldError}>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </form>
  );
}

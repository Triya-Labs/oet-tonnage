// One piece of the custom part sheet: its name, its sizes, how many, of what, and what it weighs.
import { profileIssues, type PartPrimitive } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { useSheet } from './context';
import { materialChange, materialsFor, pipeSizes, readSection, scheduleFor } from './lists';
import {
  duplicatePiece,
  labelOf,
  massText,
  ownSizes,
  removePiece,
  setInnerSize,
  setOutline,
  setPiece,
  setPieceSize,
  unitOfInput,
  type Row,
} from './sheet';
import { ShapeIcon } from './ShapeIcon';
import { OUTLINE, OUTLINE_USES, outlineSize, type Field, type FieldValue } from './shapes';
import { Choice, SizeBox } from './SizeBox';
import styles from './CustomPart.module.css';

const numeric = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

export function PieceRow({ row, n, newer }: { row: Row; n: number; newer?: (() => void) | undefined }) {
  const sheet = useSheet();
  const { bindings, edit, units } = sheet;
  const { id } = row.piece;
  const found = sheet.results.get(id);
  const kg = found?.results.reduce((s, r) => s + r.finishedKg, 0) ?? 0;
  const qty = row.type === 'part' ? undefined : numeric(found?.primitives[0]?.qty);
  const typeName =
    row.type === 'shape'
      ? t(`customPart.shape.${row.shape.key}` as StringKey)
      : row.type === 'outline'
        ? t('customPart.shape.outline')
        : row.type === 'part'
          ? row.piece.part.name
          : t('customPart.piece');
  const name = row.piece.note ?? typeName;
  const minus = kg < 0;
  const wrong = sheet.evaluation?.diagnostics.some(
    (d) =>
      d.severity === 'error' && (d.sourceId === `preview:${id}` || d.sourceId?.startsWith(`preview:${id}:`)),
  );
  const problem = wrong
    ? t(
        row.piece && 'kind' in row.piece && row.piece.kind === 'pipe'
          ? 'customPart.error.pipe'
          : 'customPart.error.misfit',
      )
    : undefined;

  return (
    <li
      className={styles.piece}
      data-row={id}
      data-selected={sheet.selected === id || undefined}
      data-hole={minus || undefined}
      aria-label={`${t('customPart.piece')} ${n}: ${name}`}
      onFocus={() => sheet.select(id)}
      onClick={() => sheet.select(id)}
    >
      <div className={styles.pieceHead}>
        <span className={styles.n} aria-hidden="true">
          {n}
        </span>
        <ShapeIcon
          shape={row.type === 'shape' ? row.shape.key : row.type === 'outline' ? OUTLINE : row.type}
          section={row.type === 'shape' ? row.piece.params['designation'] : undefined}
        />
        <span className={styles.pieceName}>
          <input
            className={styles.nameInput}
            aria-label={t('customPart.pieceName')}
            value={row.piece.note ?? ''}
            placeholder={typeName}
            onChange={(e) =>
              edit(
                (p) =>
                  setPiece(p, id, { note: e.target.value === '' ? undefined : e.target.value }, bindings),
                `name:${id}`,
              )
            }
          />
          {name !== typeName && <span className={styles.typeName}>{typeName}</span>}
        </span>
      </div>
      <div className={styles.sizes}>
        <Sizes row={row} />
        {problem && (
          <p className={styles.error} role="alert">
            {problem}
          </p>
        )}
        {newer && (
          <p className={styles.note}>
            {t('customPart.updateInnerHelp')}{' '}
            <button type="button" className={styles.link} onClick={newer}>
              {t('customPart.updateInner')}
            </button>
          </p>
        )}
      </div>
      <div className={styles.qty}>
        <SizeBox
          label={t('customPart.qty')}
          value={row.piece.qty}
          unit="count"
          negative
          result={qty}
          commit={(v, key) => edit((p) => setPiece(p, id, { qty: v }, bindings), key ?? `qty:${id}`)}
        />
      </div>
      <div className={styles.material}>{row.type !== 'part' && <Material piece={row.piece} />}</div>
      <div className={styles.weight}>
        <strong data-testid="piece-kg">{massText(kg, units)}</strong>
        {minus ? (
          <span className={styles.typeName}>{t('customPart.hole')}</span>
        ) : (
          qty !== undefined &&
          qty > 1 && (
            <span className={styles.typeName}>
              {tf('customPart.kgEach', { kg: massText(kg / qty, units) })}
            </span>
          )
        )}
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.icon}
          title={t('customPart.duplicate')}
          aria-label={`${t('customPart.duplicate')}: ${name}`}
          onClick={() => edit((p) => duplicatePiece(p, id))}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5 5h8v8H5zM3 11V3h8" />
          </svg>
        </button>
        <button
          type="button"
          className={styles.icon}
          title={t('customPart.remove')}
          aria-label={`${t('customPart.remove')}: ${name}`}
          onClick={() => edit((p) => removePiece(p, id, bindings))}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
    </li>
  );
}

function Material({ piece }: { piece: PartPrimitive }) {
  const sheet = useSheet();
  const options = materialsFor(piece, sheet.specs);
  if (options.length === 0) return null;
  const now = sheet.results.get(piece.id)?.results[0]?.material?.specName;
  const same = t('customPart.sameMaterial');
  return (
    <Choice
      label={t('customPart.material')}
      value={piece.materialSpecId ?? ''}
      options={[
        {
          value: '',
          label: now && !piece.materialSpecId ? tf('customPart.sameMaterialNow', { name: now }) : same,
        },
        ...options.map((s) => ({ value: s.id, label: s.name })),
        ...(piece.materialSpecId && !options.some((s) => s.id === piece.materialSpecId)
          ? [{ value: piece.materialSpecId, label: now ?? piece.materialSpecId }]
          : []),
      ]}
      onChange={(id) =>
        sheet.edit((p) => setPiece(p, piece.id, materialChange(piece, sheet.specs, id), sheet.bindings))
      }
    />
  );
}

function Sizes({ row }: { row: Row }) {
  const sheet = useSheet();
  const { bindings, edit } = sheet;
  const { id } = row.piece;
  const drawn = sheet.results.get(id)?.primitives[0];

  if (row.type === 'shape') {
    // The worked-out numbers of the formulas, read back through the shape.
    const worked = drawn && row.shape.read(drawn);
    const set = (key: string) => (v: FieldValue, k?: string) =>
      edit((p) => setPieceSize(p, id, key, v, bindings), k ?? `${id}:${key}`);
    return (
      <div className={styles.fields}>
        {row.shape.fields.map((f) =>
          row.shape.fields.some((x) => x.labelBy?.key === f.key) ? null : (
            <ShapeField
              key={f.key}
              field={f}
              fields={row.shape.fields}
              values={row.values}
              result={numeric(worked?.[f.key])}
              set={set}
            />
          ),
        )}
      </div>
    );
  }

  if (row.type === 'part') {
    const inner = row.piece.part;
    const sizes = ownSizes(inner).filter((i) => i.formula === undefined);
    if (sizes.length === 0) return <span className={styles.typeName}>{t('customPart.partPiece')}</span>;
    return (
      <div className={styles.fields}>
        {sizes.map((i) => (
          <SizeBox
            key={i.name}
            label={labelOf(i)}
            unit={unitOfInput(i)}
            value={row.piece.inputValues?.[i.name] ?? i.default}
            commit={(v, k) => edit((p) => setInnerSize(p, id, i.name, v, bindings), k ?? `${id}:${i.name}`)}
            clear={() => edit((p) => setInnerSize(p, id, i.name, undefined, bindings))}
          />
        ))}
      </div>
    );
  }

  if (row.type === 'other')
    return (
      <span className={styles.typeName}>
        {Object.entries(row.values)
          .map(([k, v]) => `${k} ${v}`)
          .join(' · ')}
      </span>
    );

  const { outline } = row;
  const size = outlineSize(outline.use);
  const change = (f: Parameters<typeof setOutline>[2], key?: string) =>
    edit((p) => setOutline(p, id, f, bindings), key);
  const list = drawn && drawn.params[outline.use === 'plate' ? 'points' : 'profile'];
  const worked = Array.isArray(list) ? list : [];
  const numbers = worked.filter(
    (c): c is [number, number] => typeof c[0] === 'number' && typeof c[1] === 'number',
  );
  const crossed =
    numbers.length === outline.points.length &&
    profileIssues(numbers, { closed: true }).some((i) => i.code === 'profile.self-intersecting');
  const setPoint = (at: number, axis: 0 | 1, v: FieldValue, key?: string) =>
    change(
      (o) => ({
        ...o,
        points: o.points.map((c, i) => (i === at ? (axis === 0 ? [v, c[1]] : [c[0], v]) : c)),
      }),
      key ?? `${id}:${at}:${axis}`,
    );
  return (
    <div className={styles.outline}>
      <div className={styles.fields}>
        <Choice
          label={t('customPart.outline.use')}
          value={outline.use}
          options={OUTLINE_USES.map((u) => ({ value: u, label: t(`customPart.outline.use.${u}`) }))}
          onChange={(u) => change(({ points }) => ({ use: u as (typeof OUTLINE_USES)[number], points }))}
        />
        {size && (
          <SizeBox
            label={t(size.label)}
            unit={size.unit}
            value={outline.size}
            result={numeric(drawn?.params[size.key])}
            commit={(v, k) => change((o) => ({ ...o, size: v }), k ?? `${id}:size`)}
          />
        )}
      </div>
      <ol className={styles.corners}>
        {outline.points.map(([x, y], i) => (
          <li key={i} data-row={`${id}:${i}`}>
            <span className={styles.n}>{i + 1}</span>
            <SizeBox
              label={t(outline.use === 'turned' ? 'customPart.outline.r' : 'customPart.outline.x')}
              hideLabel={i > 0}
              unit="length"
              negative={outline.use !== 'turned'}
              value={x}
              result={numeric(worked[i]?.[0])}
              commit={(v, k) => setPoint(i, 0, v, k)}
            />
            <SizeBox
              label={t('customPart.outline.y')}
              hideLabel={i > 0}
              unit="length"
              negative
              value={y}
              result={numeric(worked[i]?.[1])}
              commit={(v, k) => setPoint(i, 1, v, k)}
            />
            <button
              type="button"
              className={styles.icon}
              aria-label={tf('customPart.outline.removeCorner', { n: i + 1 })}
              disabled={outline.points.length <= 3}
              onClick={() => change((o) => ({ ...o, points: o.points.filter((_c, j) => j !== i) }))}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={styles.link}
        onClick={() => change((o) => ({ ...o, points: [...o.points, o.points.at(-1)!] }))}
      >
        {t('customPart.outline.addCorner')}
      </button>
      {crossed && (
        <p className={styles.error} role="alert">
          {t('customPart.outline.crossed')}
        </p>
      )}
    </div>
  );
}

function ShapeField({
  field: f,
  fields,
  values,
  result,
  set,
}: {
  field: Field;
  fields: readonly Field[];
  values: Readonly<Record<string, FieldValue>>;
  result: number | undefined;
  set: (key: string) => (v: FieldValue, key?: string) => void;
}) {
  const sheet = useSheet();
  const value = values[f.key];
  if (f.unit === 'choice') {
    const options = f.options ?? [];
    return (
      <Choice
        label={t(f.label)}
        value={String(value)}
        options={options.map((o) => ({ value: String(o.value), label: t(o.label) }))}
        onChange={(v) => set(f.key)(options.find((o) => String(o.value) === v)!.value)}
      />
    );
  }
  if (f.unit === 'nps' || f.unit === 'schedule') {
    const sizes = pipeSizes(sheet.datasets);
    const listed = f.unit === 'nps' ? [...sizes.keys()] : (sizes.get(String(values['nps'])) ?? []);
    const now = String(value);
    return (
      <Choice
        label={t(f.label)}
        value={now}
        options={(listed.includes(now) ? listed : [now, ...listed]).map((v) => ({
          value: v,
          label: f.unit === 'nps' ? `NPS ${v}` : v,
        }))}
        onChange={(v) => {
          set(f.key)(v, `pipe:${v}`);
          if (f.unit === 'nps')
            set('schedule')(scheduleFor(sheet.datasets, v, String(values['schedule'])), `pipe:${v}`);
        }}
      />
    );
  }
  if (f.unit === 'section')
    return (
      <SizeBox
        label={t(f.label)}
        value={value}
        unit="section"
        wide
        list={sheet.sectionListId}
        read={(text) => readSection(sheet.datasets, sheet.units, text)}
        commit={set(f.key)}
      />
    );
  const by = f.labelBy;
  const choice = by && fields.find((x) => x.key === by.key);
  const chosen = by ? String(values[by.key]) : '';
  return (
    <SizeBox
      label={t(by?.labels[chosen] ?? f.label)}
      labelSlot={
        by && choice ? (
          <Choice
            asLabel
            label={t(choice.label)}
            value={chosen}
            options={Object.entries(by.labels).map(([v, l]) => ({ value: v, label: t(l) }))}
            onChange={set(by.key)}
          />
        ) : undefined
      }
      value={value}
      unit={f.unit}
      result={result}
      commit={set(f.key)}
    />
  );
}

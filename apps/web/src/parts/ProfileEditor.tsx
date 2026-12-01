// Profile editor (PRD §12.6 "profile editor for revolve/extrude (coordinate table with drawn profile)",
// ADR-0051): the point list of the selected revolve, extrude or plate-polygon as an EditableTable beside a
// to-scale drawing of the resolved points, with the kernel's shape checks and, for a revolve, templates (dome
// with hole, crown and knuckle, cone to cylinder). Hovering a row marks its point and clicking a point marks
// its row. The drawing shows the points at the test harness values; no weight is computed here.
import { evaluateExpression, parseExpression, type PartPrimitive, type Primitive } from '@oet/tonnage-core';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { t, type StringKey } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import dialog from '../package/Dialog.module.css';
import {
  coordinateColumns,
  nextRow,
  profileDrawing,
  profileFindings,
  profileRows,
  resolvedPoints,
  withProfileRows,
  type ProfileRow,
  type ProfileShape,
} from './profile';
import { PROFILE_TEMPLATES, profileTemplate, type Coord, type TemplateId } from './profileTemplates';
import styles from './ProfileEditor.module.css';

const W = 360;
const H = 260;

let rowSeq = 0;
const freshId = () => `new-${++rowSeq}`;

function ProfileDrawingView({
  id,
  shape,
  resolved,
  marked,
  warned,
  onPick,
}: {
  id: string;
  shape: ProfileShape;
  resolved: ReturnType<typeof resolvedPoints>;
  marked: number | undefined;
  warned: ReadonlySet<number>;
  onPick: (n: number) => void;
}) {
  const d = useMemo(
    () => profileDrawing(resolved, shape, { width: W, height: H, pad: 22 }),
    [resolved, shape],
  );
  if (!d) return <p className={`${dialog.hint} ${styles.noDrawing}`}>{t('parts.profile.noDrawing')}</p>;
  const Line = d.closed ? 'polygon' : 'polyline';
  return (
    <svg
      viewBox={`0 0 ${W} ${d.height}`}
      role="img"
      aria-label={tf('parts.profile.aria', { id })}
      className={styles.drawing}
      data-testid="profile-drawing"
    >
      {d.axis && (
        <g className={styles.axis}>
          <line x1={d.axis.x} x2={d.axis.x} y1={d.axis.y1} y2={d.axis.y2} />
          <text x={d.axis.x + 4} y={d.axis.y2}>
            {t('parts.profile.axis')}
          </text>
        </g>
      )}
      {d.mirror && <Line points={d.mirror} className={styles.mirror} />}
      <Line points={d.points} className={styles.line} />
      {d.vertices.map((v) => (
        <g
          key={v.n}
          className={styles.vertex}
          data-marked={marked === v.n || undefined}
          data-warned={warned.has(v.n) || undefined}
          onClick={() => onPick(v.n)}
        >
          <title>{`${shape.axes[0]}, ${shape.axes[1]} #${v.n}`}</title>
          <circle cx={v.x} cy={v.y} r={8} className={styles.hit} />
          <circle cx={v.x} cy={v.y} r={marked === v.n ? 4 : 2.75} />
          {(v.label || marked === v.n) && (
            <text x={v.x + 6} y={v.y - 6}>
              {v.n}
            </text>
          )}
        </g>
      ))}
      {d.scaleBar && (
        <g className={styles.scaleBar} aria-hidden="true">
          <line x1={W - 16 - d.scaleBar.px} x2={W - 16} y1={d.height - 16} y2={d.height - 16} />
          <line
            x1={W - 16 - d.scaleBar.px}
            x2={W - 16 - d.scaleBar.px}
            y1={d.height - 20}
            y2={d.height - 12}
          />
          <line x1={W - 16} x2={W - 16} y1={d.height - 20} y2={d.height - 12} />
          <text x={W - 16 - d.scaleBar.px - 6} y={d.height - 12} textAnchor="end">
            {d.scaleBar.mm} mm
          </text>
        </g>
      )}
    </svg>
  );
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/** A template field's text → a coordinate (number or expression) and its value at the harness scope. */
function fieldValue(
  text: string,
  o: { names: readonly string[]; scope: Readonly<Record<string, number>>; count: boolean },
): { ok: true; coord: Coord; value: number } | { ok: false; message: string } {
  const s = text.trim();
  if (s === '') return { ok: false, message: t('table.error.required') };
  if (o.count) {
    const n = Number(s);
    return Number.isInteger(n) && n >= 1 && n <= 96
      ? { ok: true, coord: n, value: n }
      : { ok: false, message: t('parts.profile.template.count') };
  }
  if (NUMBER.test(s)) return { ok: true, coord: Number(s), value: Number(s) };
  const parsed = parseExpression(s, { names: o.names });
  if (!parsed.ok)
    return { ok: false, message: parsed.diagnostics[0]?.message ?? t('parts.profile.error.expression') };
  const r = evaluateExpression(parsed.expr, o.scope);
  if (r.diagnostics.length > 0 || !Number.isFinite(r.value))
    return { ok: false, message: r.diagnostics[0]?.message ?? t('parts.profile.error.expression') };
  return { ok: true, coord: s, value: r.value };
}

function TemplatePanel({
  names,
  scope,
  needT,
  onApply,
  onClose,
}: {
  names: readonly string[];
  scope: Readonly<Record<string, number>>;
  needT: boolean;
  onApply: (points: [Coord, Coord][]) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const [id, setId] = useState<TemplateId>('dome-hole');
  const [texts, setTexts] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(
      PROFILE_TEMPLATES.map((tp) => [tp.id, Object.fromEntries(tp.fields.map((f) => [f.name, f.start]))]),
    ),
  );
  const tpl = profileTemplate(id);
  const values = tpl.fields.map((f) => ({
    field: f,
    v: fieldValue(texts[id]![f.name] ?? '', { names, scope, count: !!f.count }),
  }));
  const fieldErrors = new Map<string, string>();
  for (const { field, v } of values) if (!v.ok) fieldErrors.set(field.name, v.message);
  if (fieldErrors.size === 0) {
    const nums = Object.fromEntries(values.map(({ field, v }) => [field.name, v.ok ? v.value : NaN]));
    const problem = tpl.check(nums);
    if (problem)
      fieldErrors.set(
        problem.field,
        tf(`parts.profile.template.reason.${problem.reason}` as StringKey, { field: problem.field }),
      );
  }
  const apply = () => {
    if (fieldErrors.size > 0) return;
    const coords = Object.fromEntries(values.map(({ field, v }) => [field.name, v.ok ? v.coord : 0]));
    onApply(tpl.build(coords));
  };
  return (
    <section className={styles.template} aria-labelledby={`${uid}-title`} data-testid="profile-template">
      <h5 id={`${uid}-title`} className={styles.templateTitle}>
        {t('parts.profile.template.title')}
      </h5>
      <label className={styles.templatePick}>
        <span>{t('parts.profile.template.pick')}</span>
        <select value={id} onChange={(e) => setId(e.target.value as TemplateId)}>
          {PROFILE_TEMPLATES.map((tp) => (
            <option key={tp.id} value={tp.id}>
              {t(`parts.profile.template.${tp.id}` as StringKey)}
            </option>
          ))}
        </select>
      </label>
      <p className={dialog.hint}>{t(`parts.profile.template.about.${id}` as StringKey)}</p>
      <div className={styles.templateFields}>
        {tpl.fields.map((f) => {
          const err = fieldErrors.get(f.name);
          const fid = `${uid}-${f.name}`;
          return (
            <label key={f.name} className={styles.templateField} htmlFor={fid}>
              <span className={styles.fieldName}>
                {f.name}
                <span className={styles.fieldUnit}>{f.count ? '' : 'mm'}</span>
              </span>
              <input
                id={fid}
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={texts[id]![f.name] ?? ''}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? `${fid}-err` : undefined}
                onChange={(e) => setTexts((s) => ({ ...s, [id]: { ...s[id]!, [f.name]: e.target.value } }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    apply();
                  }
                }}
              />
              {err && (
                <span id={`${fid}-err`} className={styles.fieldError}>
                  {err}
                </span>
              )}
            </label>
          );
        })}
      </div>
      <p className={dialog.hint}>{t('parts.profile.template.fieldHint')}</p>
      {needT && <p className={styles.warn}>{t('parts.profile.template.needT')}</p>}
      <div className={styles.templateActions}>
        <button type="button" className={dialog.secondary} onClick={onClose}>
          {t('parts.profile.template.cancel')}
        </button>
        <button type="button" className={dialog.primary} disabled={fieldErrors.size > 0} onClick={apply}>
          {t('parts.profile.template.apply')}
        </button>
      </div>
    </section>
  );
}

export function ProfileEditor({
  prim,
  shape,
  names,
  expanded,
  scope,
  onChange,
  textEditor,
}: {
  prim: PartPrimitive;
  shape: ProfileShape;
  /** The part's input names (expressions may use them). */
  names: readonly string[];
  /** The primitive as the kernel expanded it at the test harness values (numbers where resolved). */
  expanded: Primitive | undefined;
  /** Input values at the test harness, for template fields that are expressions. */
  scope: Readonly<Record<string, number>>;
  onChange: (p: PartPrimitive, key: string) => void;
  /** The plain `x, y` per line entry, shown under "Edit as text". */
  textEditor?: ReactNode;
}) {
  const [hovered, setHovered] = useState<string | undefined>();
  const [picked, setPicked] = useState<number | undefined>();
  const [templateOpen, setTemplateOpen] = useState(false);
  const [applied, setApplied] = useState<number | undefined>();
  const rows = useMemo(() => profileRows(prim, shape.param), [prim, shape.param]);
  const resolved = useMemo(() => resolvedPoints(expanded, shape.param), [expanded, shape.param]);
  const columns = useMemo(
    () => coordinateColumns({ shape, names, resolved, rows }),
    [shape, names, resolved, rows],
  );
  const findings = useMemo(() => profileFindings(shape, rows, resolved), [shape, rows, resolved]);
  const warned = useMemo(
    () => new Set(findings.filter((f) => f.severity === 'warning').flatMap((f) => f.points)),
    [findings],
  );
  const hoveredIndex = hovered ? rows.findIndex((r) => r.id === hovered) : -1;
  const marked = hoveredIndex >= 0 ? hoveredIndex + 1 : picked;
  const key = `profile:${prim.id}:${shape.param}`;

  const setRows = (next: ProfileRow[], change: TableChange) => {
    setApplied(undefined);
    const k = change.type === 'edit' ? `${key}:${change.rowId}:${change.columnId}` : `${key}:${change.type}`;
    onChange(withProfileRows(prim, shape.param, next), k);
  };

  return (
    <section className={styles.profile} aria-label={t('parts.profile.title')} data-testid="profile-editor">
      <div className={styles.head}>
        <h4 className={styles.title}>
          {t('parts.profile.title')}
          <span className={styles.axes}>
            {shape.axes[0]}, {shape.axes[1]} (mm)
          </span>
        </h4>
        {shape.revolve && !templateOpen && (
          <button type="button" className={dialog.secondary} onClick={() => setTemplateOpen(true)}>
            {t('parts.profile.template.open')}
          </button>
        )}
      </div>
      {templateOpen && (
        <TemplatePanel
          names={names}
          scope={scope}
          needT={shape.closed}
          onClose={() => setTemplateOpen(false)}
          onApply={(points) => {
            onChange(
              withProfileRows(
                prim,
                shape.param,
                points.map(([a, b], i) => ({ id: `p${i + 1}`, a, b })),
              ),
              `${key}:template:${++rowSeq}`,
            );
            setApplied(points.length);
            setTemplateOpen(false);
          }}
        />
      )}
      {applied !== undefined && (
        <p className={styles.applied} role="status">
          {tf('parts.profile.template.applied', { n: applied })}
        </p>
      )}
      <div className={styles.body}>
        <div className={styles.table}>
          <EditableTable<ProfileRow>
            label={t('parts.profile.table')}
            columns={columns}
            rows={rows}
            getRowId={(r) => r.id}
            onChange={setRows}
            createRow={() => nextRow(rows, freshId())}
            duplicateRow={(r) => ({ ...r, id: freshId() })}
            highlightRowId={hovered ?? (picked !== undefined ? rows[picked - 1]?.id : undefined)}
            onRowHover={setHovered}
            emptyHint={t('parts.profile.empty')}
          />
        </div>
        <figure className={styles.figure}>
          <ProfileDrawingView
            id={prim.id}
            shape={shape}
            resolved={resolved}
            marked={marked}
            warned={warned}
            onPick={(n) => setPicked((p) => (p === n ? undefined : n))}
          />
          <figcaption>
            <ul className={styles.findings} data-testid="profile-findings">
              {findings.map((f, i) => (
                <li key={i} data-severity={f.severity}>
                  {f.text}
                </li>
              ))}
            </ul>
          </figcaption>
        </figure>
      </div>
      <p className={dialog.hint}>{t('parts.profile.hint')}</p>
      {textEditor && (
        <details className={styles.text}>
          <summary>{t('parts.profile.textToggle')}</summary>
          {textEditor}
        </details>
      )}
    </section>
  );
}

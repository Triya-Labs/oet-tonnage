// Tubesheet layout preview (PRD §9.2, ADR-0058): the kernel's tube layout drawn to scale on the tubesheet face
// — shell ID, outer tube limit, pass lanes, the impingement plate and one circle per tube hole (a single path
// per pass compartment parity). Looking only: every number comes from `exchangerTubeCount`.
import { display, type ExchangerBody, type TubeLayout, type UnitSystem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import type { TubeEstimate } from './exchanger';
import { MAX_PREVIEW_HOLES, holesPath, impingementTop, n } from './tubesheetGeometry';
import styles from './TubesheetPreview.module.css';

export function TubesheetPreview({
  estimate,
  body,
  unitSystem,
}: {
  estimate: TubeEstimate | null;
  body: ExchangerBody;
  unitSystem: UnitSystem;
}) {
  if (!estimate) return <p className={styles.note}>{t('exchanger.preview.waiting')}</p>;
  if (!estimate.ok) {
    return (
      <p className={styles.note} role="status">
        {tf('exchanger.preview.unavailable', { reason: estimate.message })}
      </p>
    );
  }
  const { value } = estimate;
  const otl = value.otl;
  const layout: TubeLayout | undefined = value.layout;
  const len = (mm: number) => display(mm, 'length', unitSystem).text;
  const shellR = otl.shellIdMm / 2;
  const otlR = otl.otlMm / 2;
  const pad = shellR * 0.06;
  const view = `${n(-shellR - pad)} ${n(-shellR - pad)} ${n(2 * (shellR + pad))} ${n(2 * (shellR + pad))}`;
  const drawn = layout !== undefined && layout.holeCount <= MAX_PREVIEW_HOLES;
  const r = body.tubes.od / 2;
  const imp = body.impingement;
  const top = imp ? impingementTop(otl.otlMm, imp.width) : null;
  const caption =
    body.tubes.count !== undefined && body.tubes.count !== value.countEstimated
      ? tf('exchanger.preview.captionDatasheet', {
          count: body.tubes.count,
          estimated: value.countEstimated,
          otl: len(otl.otlMm),
        })
      : tf('exchanger.preview.caption', {
          count: value.count,
          holes: value.holesEstimated,
          otl: len(otl.otlMm),
          passes: body.tubes.passes,
        });
  const parity = (c: number) => c % 2;
  return (
    <figure className={styles.figure}>
      <svg
        className={styles.svg}
        viewBox={view}
        role="img"
        aria-label={tf('exchanger.preview.label', { holes: value.holesEstimated, otl: len(otl.otlMm) })}
        data-testid="tubesheet-preview"
      >
        {/* The layout's y points up; SVG's points down. */}
        <g transform="scale(1,-1)">
          <circle className={styles.shell} cx={0} cy={0} r={n(shellR)} />
          <circle className={styles.otl} cx={0} cy={0} r={n(otlR)} />
          {layout?.lanes.map((lane, i) => {
            const half = Math.sqrt(Math.max(0, otlR * otlR - lane.offsetMm * lane.offsetMm));
            return lane.axis === 'h' ? (
              <line
                key={i}
                className={styles.lane}
                data-role={lane.role}
                x1={-n(half)}
                x2={n(half)}
                y1={n(lane.offsetMm)}
                y2={n(lane.offsetMm)}
              />
            ) : (
              <line
                key={i}
                className={styles.lane}
                data-role={lane.role}
                y1={-n(half)}
                y2={n(half)}
                x1={n(lane.offsetMm)}
                x2={n(lane.offsetMm)}
              />
            );
          })}
          {drawn &&
            [0, 1].map((p) => (
              <path
                key={p}
                className={styles.holes}
                data-parity={p}
                d={holesPath(
                  layout.holes.filter((h) => parity(h.compartment) === p),
                  r,
                )}
              />
            ))}
          {imp && top !== null && (
            <rect
              className={styles.impingement}
              x={n(-imp.width / 2)}
              y={n(top - imp.thickness)}
              width={n(imp.width)}
              height={n(imp.thickness)}
            />
          )}
        </g>
      </svg>
      <figcaption className={styles.caption}>{caption}</figcaption>
      {!drawn && layout !== undefined && (
        <p className={styles.note}>
          {tf('exchanger.preview.formula', { holes: layout.holeCount, count: value.countEstimated })}
        </p>
      )}
      {layout === undefined && (
        <p className={styles.note}>
          {tf('exchanger.preview.formula', { holes: value.holesEstimated, count: value.countEstimated })}
        </p>
      )}
      <ul className={styles.legend} aria-hidden="true">
        <li data-key="shell">{t('exchanger.preview.legendShell')}</li>
        <li data-key="otl">{t('exchanger.preview.legendOtl')}</li>
        {(layout?.lanes.length ?? 0) > 0 && <li data-key="lane">{t('exchanger.preview.legendLane')}</li>}
        {imp && <li data-key="impingement">{t('exchanger.preview.legendImpingement')}</li>}
      </ul>
    </figure>
  );
}

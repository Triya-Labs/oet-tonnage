// Elevation sketch (PRD §8.2, UI-DESIGN §4 Sketch, ADR-0032): the kernel's bodyLayout drawn to scale as SVG.
// Hovering an element highlights its row in the Elements table and the other way round (ui store). Nozzles,
// supports, platforms and insulation join as their tabs land (M3.4–M3.5).
import {
  display,
  unitLabel,
  type BodyLayout,
  type InsulationLayer,
  type NozzleRow,
  type ProjectionRow,
  type SupportItem,
  type UnitSystem,
} from '@oet/tonnage-core';
import { useId, useMemo } from 'react';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { useUiStore } from '../store/ui';
import { sketchFittings } from './fittings';
import { sketchGeometry } from './geometry';
import { insulationBands } from './insulation';
import type { JacketMark } from './jacket';
import styles from './VesselSketch.module.css';

const NONE: readonly never[] = [];

export function VesselSketch({
  layout,
  tag,
  unitSystem,
  insulation = [],
  nozzles = NONE,
  supports = NONE,
  projectionTable = NONE,
  defaultElementId,
  jackets = NONE,
}: {
  layout: BodyLayout;
  tag: string;
  unitSystem: UnitSystem;
  /** Insulation layers, drawn as hatched bands under the elements they cover (ADR-0041). */
  insulation?: readonly InsulationLayer[];
  nozzles?: readonly NozzleRow[];
  supports?: readonly SupportItem[];
  projectionTable?: readonly ProjectionRow[];
  /** Element a nozzle without `elementId` sits on (the first shell). */
  defaultElementId?: string | undefined;
  /** Jackets round the stack, drawn as dashed outlines (ADR-0086). */
  jackets?: readonly JacketMark[];
}) {
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const fittings = useMemo(
    () => sketchFittings(layout, { nozzles, supports, projectionTable, defaultElementId }),
    [layout, nozzles, supports, projectionTable, defaultElementId],
  );
  const g = useMemo(() => sketchGeometry(layout, fittings.bounds), [layout, fittings.bounds]);
  const bands = useMemo(() => insulationBands(layout, insulation, layout.orientation), [layout, insulation]);
  const hatch = useId();
  const len = (v: number) => display(v, 'length', unitSystem).text;
  const unit = unitLabel('length', unitSystem);

  return (
    <figure className={styles.figure}>
      <svg
        className={styles.svg}
        viewBox={g.viewBox}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={tf('sketch.label', { tag })}
        data-testid="vessel-sketch"
        onMouseLeave={() => setHovered(undefined)}
      >
        <defs>
          {(['hot', 'cold'] as const).map((kind) => (
            <pattern
              key={kind}
              id={`${hatch}-${kind}`}
              width={g.hatchSize}
              height={g.hatchSize}
              patternUnits="userSpaceOnUse"
              patternTransform={kind === 'hot' ? 'rotate(45)' : 'rotate(-45)'}
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={g.hatchSize}
                className={styles.hatchLine}
                data-kind={kind}
                strokeWidth={g.hatchSize * 0.14}
              />
            </pattern>
          ))}
        </defs>
        <line className={styles.axis} {...g.axis} vectorEffect="non-scaling-stroke" />
        {bands.map((b) => (
          <path
            key={`${b.layerId}:${b.elementId}`}
            d={b.d}
            className={styles.insulation}
            data-kind={b.kind}
            data-testid="insulation-band"
            data-layer-id={b.layerId}
            data-hovered={b.layerId === hovered ? 'true' : undefined}
            fill={`url(#${hatch}-${b.kind})`}
            vectorEffect="non-scaling-stroke"
          >
            <title>
              {tf('sketch.insulation', { kind: t(`insulation.kind.${b.kind}`), t: len(b.thickness), unit })}
            </title>
          </path>
        ))}
        {g.shapes.map((s) => (
          <path
            key={s.elementId}
            d={s.d}
            className={styles.shape}
            data-role={s.role}
            data-valid={s.valid}
            data-hovered={s.elementId === hovered ? 'true' : undefined}
            data-element-id={s.elementId}
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => setHovered(s.elementId)}
          >
            <title>
              {tf('sketch.element', { type: t(`element.${s.type}` as StringKey), n: s.index + 1 })}
            </title>
          </path>
        ))}
        {jackets.map((m) => (
          <path
            key={m.jacketId}
            d={m.d}
            className={styles.jacket}
            data-testid="jacket-mark"
            data-hovered={m.jacketId === hovered ? 'true' : undefined}
            data-row-id={m.jacketId}
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => setHovered(m.jacketId)}
          >
            <title>{t('template.reactor.jacket.sketch')}</title>
          </path>
        ))}
        {fittings.supports.map((m) => (
          <path
            key={m.itemId}
            d={m.d}
            className={styles.support}
            data-hovered={m.itemId === hovered ? 'true' : undefined}
            data-row-id={m.itemId}
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => setHovered(m.itemId)}
          >
            <title>{t('sketch.support', { name: m.partId.replace(/^builtin\./, '') })}</title>
          </path>
        ))}
        {fittings.nozzles.map((m) => (
          <g
            key={m.rowId}
            className={styles.nozzle}
            data-hovered={m.rowId === hovered ? 'true' : undefined}
            data-row-id={m.rowId}
            onMouseEnter={() => setHovered(m.rowId)}
          >
            <path d={m.d} vectorEffect="non-scaling-stroke" />
            <text
              x={m.label.x}
              y={m.label.y}
              textAnchor={m.label.anchor}
              fontSize={fittings.labelSize}
              className={styles.nozzleMark}
            >
              {m.label.text}
            </text>
            <title>
              {tf('sketch.nozzle', { mark: m.mark, size: nozzles.find((n) => n.id === m.rowId)?.nps ?? '' })}
            </title>
          </g>
        ))}
        {g.tangentLines.map((l, i) => (
          <line key={i} className={styles.tl} {...l} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <figcaption className={`num ${styles.caption}`}>
        {g.tlToTl !== undefined
          ? tf('sketch.overall', { tl: len(g.tlToTl), overall: len(g.overall), unit })
          : tf('sketch.overallNoTl', { overall: len(g.overall), unit })}
      </figcaption>
    </figure>
  );
}

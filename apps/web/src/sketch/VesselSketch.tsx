// Elevation sketch (PRD §8.2, UI-DESIGN §4 Sketch, ADR-0032): the kernel's bodyLayout drawn to scale as SVG.
// Hovering an element highlights its row in the Elements table and the other way round (ui store). Nozzles,
// supports, platforms and insulation join as their tabs land (M3.4–M3.5).
import { display, unitLabel, type BodyLayout, type UnitSystem } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { useUiStore } from '../store/ui';
import { sketchGeometry } from './geometry';
import styles from './VesselSketch.module.css';

export function VesselSketch({
  layout,
  tag,
  unitSystem,
}: {
  layout: BodyLayout;
  tag: string;
  unitSystem: UnitSystem;
}) {
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const g = useMemo(() => sketchGeometry(layout), [layout]);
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
        <line className={styles.axis} {...g.axis} vectorEffect="non-scaling-stroke" />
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

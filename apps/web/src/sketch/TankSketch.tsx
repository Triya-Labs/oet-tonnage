// Tank elevation sketch (PRD §8.2, UI-DESIGN §4 Sketch, ADR-0072): `tankSketch` from the kernel drawn as SVG.
// Shell courses, bottom, roof, curb angle, wind girders and the stairway or ladder, and under a supported cone the
// roof plan (rafters, girder ring, columns, ADR-0073); an area that is not entered
// or not built yet is drawn as a stand-in (dashed) or left out. Hover highlights the matching row, and back.
import {
  display,
  tankSketch,
  unitLabel,
  type TankBody,
  type TankSketchStairRules,
  type UnitSystem,
} from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { useUiStore } from '../store/ui';
import type { DimKind } from './draft';
import { SketchFrame } from './SketchFrame';
import {
  tankDraft,
  tankRoofPlanView,
  tankSketchView,
  type TankRoofPlanShape,
  type TankSketchShape,
} from './tankGeometry';
import styles from './VesselSketch.module.css';

function title(s: TankSketchShape, roofType: TankBody['roof']['type']): string {
  switch (s.kind) {
    case 'course':
      return tf('sketch.tankCourse', { n: (s.index ?? 0) + 1 });
    case 'bottom':
      return t('sketch.tankBottom');
    case 'roof':
      return t(`sketch.tankRoof.${roofType}` as StringKey);
    case 'curb-angle':
      return t('sketch.tankCurbAngle');
    case 'wind-girder':
      return tf('sketch.tankWindGirder', { n: (s.index ?? 0) + 1 });
    case 'stairs':
      return t('sketch.tankSpiral');
    default:
      return t('sketch.tankLadder');
  }
}

const PLAN_TITLE: Record<TankRoofPlanShape['kind'], StringKey> = {
  'plan-edge': 'sketch.tankRoof.cone-supported',
  rafters: 'sketch.tankRafters',
  girders: 'sketch.tankGirders',
  columns: 'sketch.tankColumns',
};

export function TankSketch({
  equipmentId,
  tag,
  body,
  unitSystem,
  insulationMm = 0,
  stairRules,
  cgMm,
  cgAcrossMm,
}: {
  equipmentId: string;
  tag: string;
  body: TankBody;
  unitSystem: UnitSystem;
  /** Shell insulation thickness, mm (the stairway stands off it, as the access builder measures). */
  insulationMm?: number;
  /** Stair width, rise and tread from `rules.tank`, for the stairway's turns (the access builder's inputs). */
  stairRules?: TankSketchStairRules | undefined;
  /** Centre of gravity above the top of the bottom plate, mm (the kernel's, ADR-0111); drawn only when given. */
  cgMm?: number | undefined;
  /** Its offset across the axis in the drawing plane, mm (`sketchCg`). */
  cgAcrossMm?: number | undefined;
}) {
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const sketch = useMemo(
    () => tankSketch(body, { insulationMm, ...(stairRules ? { stairRules } : {}) }),
    [body, insulationMm, stairRules],
  );
  const len = (v: number) => display(v, 'length', unitSystem).text;
  const unit = unitLabel('length', unitSystem);
  const draft = useMemo(
    () =>
      tankDraft(
        sketch,
        body.diameter,
        (kind: DimKind, v: number) =>
          tf(`sketch.dim.${kind}` as StringKey, { v: display(v, 'length', unitSystem).text, unit }),
        cgMm === undefined ? undefined : { axialMm: cgMm, acrossMm: cgAcrossMm },
      ),
    [sketch, body.diameter, unitSystem, unit, cgMm, cgAcrossMm],
  );
  const view = useMemo(
    () => tankSketchView(equipmentId, sketch, draft.bounds),
    [equipmentId, sketch, draft.bounds],
  );
  const plan = useMemo(
    () => (sketch.roofPlan ? tankRoofPlanView(equipmentId, sketch.roofPlan) : undefined),
    [equipmentId, sketch],
  );
  const hasMarks = view.shapes.some((s) => s.schematic && s.kind !== 'roof');

  return (
    <figure className={styles.figure}>
      <SketchFrame title="elevation" tag={tag}>
        <svg
          className={styles.svg}
          viewBox={view.viewBox}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={tf('sketch.tankLabel', { tag })}
          data-testid="tank-sketch"
          onMouseLeave={() => setHovered(undefined)}
        >
          <line
            className={`sk-cl ${styles.axis}`}
            {...view.axis}
            vectorEffect="non-scaling-stroke"
            pathLength={1}
          />
          <line
            className={`sk-tl ${styles.tl}`}
            {...view.datum}
            vectorEffect="non-scaling-stroke"
            pathLength={1}
          />
          {view.shapes.map((s, i) => (
            <path
              key={`${s.id}:${s.kind}:${i}`}
              d={s.d}
              className={`sk-line ${styles.shape}`}
              pathLength={1}
              data-role={s.kind === 'bottom' ? 'support' : 'pressure'}
              data-tank-part={s.kind}
              data-schematic={s.schematic ? 'true' : undefined}
              data-valid="true"
              data-hovered={s.id === hovered ? 'true' : undefined}
              data-element-id={s.id}
              fill={s.kind === 'stairs' || s.kind === 'ladder' ? 'none' : undefined}
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => setHovered(s.id)}
            >
              <title>{title(s, sketch.roof.type)}</title>
            </path>
          ))}
          {draft.dims.map((d) => (
            <g
              key={d.kind}
              className={`sk-dim ${styles.dim}`}
              data-testid="sketch-dimension"
              data-kind={d.kind}
            >
              <path
                d={d.ext}
                className={`sk-ext ${styles.ext}`}
                vectorEffect="non-scaling-stroke"
                pathLength={1}
              />
              <line {...d.line} className={styles.dimLine} vectorEffect="non-scaling-stroke" pathLength={1} />
              <path d={d.arrows} className={styles.arrow} />
              <text
                x={d.label.x}
                y={d.label.y}
                fontSize={d.label.fontSize}
                textAnchor="middle"
                transform={d.label.rotate ? `rotate(${d.label.rotate} ${d.label.x} ${d.label.y})` : undefined}
                className={styles.dimText}
              >
                {d.text}
              </text>
            </g>
          ))}
          {draft.cg && (
            <g className={`sk-cg ${styles.cg}`} data-testid="sketch-cg">
              <path d={draft.cg.fill} className={styles.cgFill} />
              <path d={draft.cg.d} vectorEffect="non-scaling-stroke" />
              <title>{t('sketch.cg')}</title>
            </g>
          )}
        </svg>
      </SketchFrame>
      {plan && sketch.roofPlan && (
        <SketchFrame title="plan" tag={tag}>
          <svg
            className={`${styles.svg} ${styles.plan}`}
            viewBox={plan.viewBox}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={tf('sketch.tankPlanLabel', { tag })}
            data-testid="tank-roof-plan"
            onMouseLeave={() => setHovered(undefined)}
          >
            {plan.shapes.map((s) => (
              <path
                key={s.kind}
                d={s.d}
                className={`sk-line ${styles.shape}`}
                pathLength={1}
                data-plan-part={s.kind}
                data-hovered={s.id === hovered ? 'true' : undefined}
                data-element-id={s.id}
                vectorEffect="non-scaling-stroke"
                onMouseEnter={() => setHovered(s.id)}
              >
                <title>{t(PLAN_TITLE[s.kind])}</title>
              </path>
            ))}
          </svg>
        </SketchFrame>
      )}
      <figcaption className={`num ${styles.caption}`}>
        {tf('sketch.tankCaption', {
          d: len(body.diameter),
          h: len(sketch.shellHeightMm),
          overall: len(sketch.overallHeightMm),
          unit,
        })}
        {sketch.roof.schematic && <span> · {t('sketch.tankRoofSchematic')}</span>}
        {hasMarks && <span> · {t('sketch.tankMarks')}</span>}
        {sketch.roofPlan && (
          <span>
            {' · '}
            {tf('sketch.tankPlanCaption', {
              rafters: sketch.roofPlan.rafterAnglesDeg.length,
              girders: sketch.roofPlan.ring?.girderCount ?? 0,
              columns: sketch.roofPlan.columns.length,
            })}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

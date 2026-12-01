// Live schematic preview (PRD §12.6, ADR-0050): the expanded primitives to one scale, elevation or plan, with
// a scale bar. Holes are dashed in the error colour; the selected primitive is outlined in the accent colour.
import type { Primitive } from '@oet/tonnage-core';
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { layoutPreview, primitiveGlyph, type PreviewView, type Shape } from './preview';
import styles from './PartEditor.module.css';

/** Text inside a token: the rate kinds' measure; `?` for a primitive whose numbers are not resolved. */
const TOKEN: Partial<Record<Primitive['kind'], string>> = { fixed: 'kg', area: 'm²', volume: 'm³' };

const W = 520;
const H = 300;
/** Smallest drawn height of the preview, px of the viewBox. */
const MIN_H = 140;

function ShapeEl({ s }: { s: Shape }) {
  if (s.type === 'rect')
    return <rect x={s.x} y={s.y} width={Math.max(s.w, 0.75)} height={Math.max(s.h, 0.75)} />;
  if (s.type === 'circle') return <circle cx={s.cx} cy={s.cy} r={Math.max(s.r, 0.75)} />;
  const d = s.points.map(([x, y]) => `${x},${y}`).join(' ');
  return s.closed ? <polygon points={d} /> : <polyline points={d} />;
}

export function PartPreview({
  primitives,
  idPrefix,
  view,
  selectedId,
  onSelect,
}: {
  primitives: readonly Primitive[];
  idPrefix: string;
  view: PreviewView;
  /** Local primitive id (`web`). */
  selectedId: string | undefined;
  onSelect: (localId: string) => void;
}) {
  const layout = useMemo(
    () =>
      layoutPreview(
        primitives.map((p) => primitiveGlyph(p, view, idPrefix)),
        { width: W, height: H, pad: 20, labelHeight: 20, top: 28 },
      ),
    [primitives, view, idPrefix],
  );
  // Crop the empty space above the drawings (plates in elevation are thin): keep room for the scale bar.
  const top = Math.min(H - MIN_H, Math.max(0, Math.min(...layout.placed.map((p) => p.y), H) - 44));
  return (
    <figure className={styles.preview}>
      <svg
        viewBox={`0 ${top} ${W} ${H - top}`}
        role="img"
        aria-label={tf('parts.preview.aria', { view: t(`parts.preview.${view}`) })}
        className={styles.previewSvg}
        data-testid="part-preview"
      >
        {layout.placed.map((p) => {
          const g = p.glyph;
          const selected = g.label === selectedId;
          return (
            <g
              key={g.id}
              className={styles.glyph}
              data-negative={g.negative || undefined}
              data-selected={selected || undefined}
              data-token={!g.toScale || undefined}
              onClick={() => onSelect(g.label)}
            >
              <title>
                {g.toScale ? g.label : tf('parts.preview.notToScale', { id: g.label })}
                {g.qty !== 1 ? ` × ${g.qty}` : ''}
              </title>
              <rect className={styles.hit} x={p.x - 4} y={p.y - 4} width={p.w + 8} height={p.h + 8} />
              {p.shapes.map((s, i) => (
                <ShapeEl key={i} s={s} />
              ))}
              {!g.toScale && (
                <text x={p.labelX} y={p.y + p.h / 2 + 4} textAnchor="middle" className={styles.tokenText}>
                  {TOKEN[primitives.find((x) => x.id === g.id)?.kind ?? 'fixed'] ?? '?'}
                </text>
              )}
              <text x={p.labelX} y={p.labelY} textAnchor="middle" className={styles.glyphLabel}>
                {g.qty === 1 ? g.label : `${g.label} ×${g.qty}`}
              </text>
            </g>
          );
        })}
        {layout.scaleBar && (
          <g className={styles.scaleBar} aria-hidden="true">
            <line x1={W - 20 - layout.scaleBar.px} x2={W - 20} y1={top + 14} y2={top + 14} />
            <line
              x1={W - 20 - layout.scaleBar.px}
              x2={W - 20 - layout.scaleBar.px}
              y1={top + 10}
              y2={top + 18}
            />
            <line x1={W - 20} x2={W - 20} y1={top + 10} y2={top + 18} />
            <text x={W - 20 - layout.scaleBar.px / 2} y={top + 30} textAnchor="middle">
              {layout.scaleBar.mm} mm
            </text>
          </g>
        )}
      </svg>
      <figcaption className={styles.caption}>
        {layout.placed.length === 0 ? t('parts.preview.empty') : t('parts.preview.caption')}
      </figcaption>
    </figure>
  );
}

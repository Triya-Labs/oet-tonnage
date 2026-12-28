// A picture with its dimension lines (`picture.ts`), for the custom part sheet and the size sheet of an item.
import type { Shape } from '../parts/preview';
import { pathOf, placePicture, type Dim, type Picture } from './picture';
import styles from './CustomPart.module.css';

export function Drawn({ s }: { s: Shape }) {
  if (s.type === 'rect') return <rect x={s.x} y={s.y} width={s.w} height={s.h} />;
  if (s.type === 'circle') return <circle cx={s.cx} cy={s.cy} r={s.r} />;
  const d = s.points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  return s.closed ? <polygon points={d} /> : <polyline points={d} fill="none" />;
}

export function DrawnPicture<D extends Dim>({
  picture,
  label,
  hole,
  text,
  isActive,
  width = 340,
  height = 230,
}: {
  picture: Picture & { dims: D[] };
  label: string;
  hole: boolean;
  text: (dim: D) => string;
  isActive?: (dim: D) => boolean;
  width?: number;
  height?: number;
}) {
  const placed = placePicture(picture, width, height);
  const round = pathOf(placed.shapes);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <g className={styles.solid} data-hole={hole || undefined}>
        {round ? <path d={round} fillRule="evenodd" /> : placed.shapes.map((s, i) => <Drawn key={i} s={s} />)}
      </g>
      {placed.axis && (
        <line
          className={styles.axis}
          x1={placed.axis.x}
          x2={placed.axis.x}
          y1={placed.axis.y1}
          y2={placed.axis.y2}
        />
      )}
      {placed.dims.map((d) => (
        <g
          key={`${d.dim.label}:${d.dim.side}:${d.dim.level}`}
          className={styles.dim}
          data-active={isActive?.(d.dim as D) || undefined}
        >
          <line x1={d.w1[0]} y1={d.w1[1]} x2={d.x1} y2={d.y1} className={styles.witness} />
          <line x1={d.w2[0]} y1={d.w2[1]} x2={d.x2} y2={d.y2} className={styles.witness} />
          <line x1={d.x1} y1={d.y1} x2={d.x2} y2={d.y2} />
          {[
            [d.x1, d.y1],
            [d.x2, d.y2],
          ].map(([x, y], i) => (
            <line key={i} x1={x! - 3} y1={y! + 3} x2={x! + 3} y2={y! - 3} />
          ))}
          <text
            x={d.tx}
            y={d.ty}
            textAnchor="middle"
            {...(d.vertical ? { transform: `rotate(-90 ${d.tx} ${d.ty})` } : {})}
          >
            {text(d.dim as D)}
          </text>
        </g>
      ))}
    </svg>
  );
}

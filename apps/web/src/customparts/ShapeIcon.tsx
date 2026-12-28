import { OUTLINE, OUTLINE_ICON, shapeByKey } from './shapes';
import styles from './CustomPart.module.css';

/** A part inside a part: a plate with two pieces on it. */
const PART_ICON = 'M6 30H46V36H6ZM14 30V12H20V30M30 30V18H40V30';

export function ShapeIcon({ shape }: { shape: string }) {
  const d = shape === OUTLINE || shape === 'other' ? OUTLINE_ICON : (shapeByKey(shape)?.icon ?? PART_ICON);
  return (
    <svg className={styles.shapeIcon} viewBox="0 0 52 44" aria-hidden="true">
      <path d={d} fillRule="evenodd" />
    </svg>
  );
}

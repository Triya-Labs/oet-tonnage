import { OUTLINE, OUTLINE_ICON, shapeByKey } from './shapes';
import styles from './CustomPart.module.css';

/** A part inside a part: a plate with two pieces on it. */
const PART_ICON = 'M6 30H46V36H6ZM14 30V12H20V30M30 30V18H40V30';

/** Rolled sections that are not a beam, by how their name begins. */
const SECTION_ICONS: readonly [RegExp, string][] = [
  [/^(ISJC|ISLC|ISMC|UPN|MC|C)\s*\d/i, 'M14 6H38V11H19V33H38V38H14Z'],
  [/^(ISA|L)\s*\d/i, 'M12 6H17V33H40V38H12Z'],
  [/^(SHS|RHS)\b/i, 'M10 6H42V38H10ZM15 11V33H37V11Z'],
  [/^CHS\b/i, 'M26 6A16 16 0 1 1 26 38A16 16 0 1 1 26 6ZM26 11A11 11 0 1 0 26 33A11 11 0 1 0 26 11Z'],
];

/** `section` is the designation of a standard section, which decides between beam, channel, angle and hollow. */
export function ShapeIcon({ shape, section }: { shape: string; section?: unknown }) {
  const rolled =
    typeof section === 'string' ? SECTION_ICONS.find(([re]) => re.test(section.trim()))?.[1] : undefined;
  const d =
    rolled ??
    (shape === OUTLINE || shape === 'other' ? OUTLINE_ICON : (shapeByKey(shape)?.icon ?? PART_ICON));
  return (
    <svg className={styles.shapeIcon} viewBox="0 0 52 44" aria-hidden="true">
      <path d={d} fillRule="evenodd" />
    </svg>
  );
}

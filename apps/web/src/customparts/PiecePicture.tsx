// The picture beside the custom part sheet: the piece being worked on with its sizes, and under it every piece to one
// scale. Drawn from the kernel's worked-out numbers (`picture.ts`).
import type { Primitive } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { layoutPreview, type Glyph } from '../parts/preview';
import { useSheet } from './context';
import { Drawn, DrawnPicture } from './DrawnPicture';
import { pathOf, pictureOf } from './picture';
import { ShapeIcon } from './ShapeIcon';
import { numberText, unitText, type Row } from './sheet';
import { OUTLINE } from './shapes';
import styles from './CustomPart.module.css';

const nameOf = (row: Row): string =>
  row.piece.note ??
  (row.type === 'shape'
    ? t(`customPart.shape.${row.shape.key}` as StringKey)
    : row.type === 'part'
      ? row.piece.part.name
      : t('customPart.shape.outline'));

export function PiecePicture({ row }: { row: Row | undefined }) {
  const sheet = useSheet();
  if (!row) return null;
  const drawn: Primitive | undefined =
    row.type === 'part' ? undefined : sheet.results.get(row.piece.id)?.primitives[0];
  const pic = drawn && pictureOf(drawn);
  const name = nameOf(row);
  const weightOnly = drawn && ['fixed', 'area', 'volume'].includes(drawn.kind);
  const mm = (v: number) => numberText(Math.round(v * 10) / 10, 'length', sheet.units);
  const hole = drawn !== undefined && drawn.qty < 0;
  return (
    <figure className={styles.picture} data-testid="piece-picture">
      <figcaption className={styles.pictureName}>{name}</figcaption>
      {pic ? (
        <DrawnPicture
          picture={pic}
          hole={hole}
          label={tf('customPart.pictureOf', { name })}
          text={(d) => `${t(d.label)} ${mm(d.mm)}`}
        />
      ) : (
        <div className={styles.noPicture}>
          <ShapeIcon
            shape={row.type === 'shape' ? row.shape.key : row.type === 'outline' ? OUTLINE : row.type}
            section={row.type === 'shape' ? row.piece.params['designation'] : undefined}
          />
          {row.type !== 'part' && (row.type !== 'shape' || !['section', 'pipe'].includes(row.shape.key)) && (
            <span>{t(weightOnly ? 'customPart.noPicture' : 'customPart.noPictureYet')}</span>
          )}
        </div>
      )}
      {row.type === 'shape' && drawn && <Caption row={row} drawn={drawn} />}
    </figure>
  );
}

/** Every size in words, with what the formulas work out to. */
function Caption({ row, drawn }: { row: Extract<Row, { type: 'shape' }>; drawn: Primitive }) {
  const { units } = useSheet();
  const worked = row.shape.read(drawn) ?? {};
  const list = row.shape.fields.flatMap((f) => {
    const v = worked[f.key];
    if (v === undefined || f.unit === 'choice') return [];
    const label = t(f.labelBy?.labels[String(worked[f.labelBy.key])] ?? f.label);
    const text = typeof v === 'number' ? numberText(v, f.unit, units) : v;
    const unit = unitText(f.unit, units);
    return [`${label} ${text}${unit && unit !== '°' ? ' ' : ''}${unit}`];
  });
  return <p className={styles.caption}>{list.join(' · ')}</p>;
}

const SW = 340;
const SH = 120;

/** All pieces side by side to one scale; a tap goes to the piece. */
export function AllPieces({ rows }: { rows: readonly Row[] }) {
  const sheet = useSheet();
  const glyphs = rows.flatMap((row): Glyph[] => {
    const p = sheet.results.get(row.piece.id)?.primitives[0];
    const pic = row.type !== 'part' && p ? pictureOf(p) : undefined;
    if (!pic || !p) return [];
    return [
      {
        id: row.piece.id,
        label: nameOf(row),
        qty: p.qty,
        negative: p.qty < 0,
        shapes: pic.shapes,
        toScale: true,
      },
    ];
  });
  if (glyphs.length < 2) return null;
  const { placed } = layoutPreview(glyphs, { width: SW, height: SH, pad: 8, labelHeight: 0 });
  return (
    <figure className={styles.all}>
      <figcaption>{t('customPart.allPieces')}</figcaption>
      <svg viewBox={`0 0 ${SW} ${SH}`} role="img" aria-label={t('customPart.allPieces')}>
        {placed.map((p) => {
          const round = pathOf(p.shapes);
          return (
            <g
              key={p.glyph.id}
              className={styles.solid}
              data-hole={p.glyph.negative || undefined}
              data-selected={sheet.selected === p.glyph.id || undefined}
              onClick={() => sheet.select(p.glyph.id)}
            >
              <title>{p.glyph.label}</title>
              {round ? (
                <path d={round} fillRule="evenodd" />
              ) : (
                p.shapes.map((s, i) => <Drawn key={i} s={s} />)
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

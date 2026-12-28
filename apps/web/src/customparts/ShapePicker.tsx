// The shapes to build with, by name and outline, and the user's own parts to put inside this one.
import type { Part } from '@oet/tonnage-core';
import { useId, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { ShapeIcon } from './ShapeIcon';
import { OUTLINE, SHAPES, SHAPE_GROUPS } from './shapes';
import styles from './CustomPart.module.css';

export function ShapePicker({
  onPick,
  saved,
  onPart,
}: {
  onPick: (shape: string) => void;
  saved: readonly Part[];
  onPart: (part: Part) => void;
}) {
  const [find, setFind] = useState('');
  const id = useId();
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const name = (key: string) => t(`customPart.shape.${key}` as StringKey);
  const matches = (key: string) => words.every((w) => name(key).toLowerCase().includes(w));
  const groups = SHAPE_GROUPS.map((g) => ({
    g,
    keys: [
      ...SHAPES.filter((s) => s.group === g).map((s) => s.key),
      ...(g === 'plates' ? [OUTLINE] : []),
    ].filter(matches),
  })).filter((x) => x.keys.length > 0);
  return (
    <nav className={styles.picker} aria-label={t('customPart.addPiece')}>
      <h3 className={styles.groupLabel}>{t('customPart.addPiece')}</h3>
      <input
        type="search"
        className={styles.find}
        placeholder={t('customPart.find')}
        aria-label={t('customPart.find')}
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      {saved.length > 0 && (
        <>
          <label htmlFor={id} className="visually-hidden">
            {t('customPart.addSaved')}
          </label>
          <select
            id={id}
            className={styles.select}
            value=""
            onChange={(e) => {
              const p = saved.find((x) => x.id === e.target.value);
              if (p) onPart(p);
            }}
          >
            <option value="">{t('customPart.addSaved')}</option>
            {saved.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </>
      )}
      <div className={styles.groups}>
        {groups.map(({ g, keys }) => (
          <section key={g}>
            <h4 className={styles.groupName}>{t(`customPart.group.${g}`)}</h4>
            <div className={styles.shapes}>
              {keys.map((key) => (
                <button key={key} type="button" className={styles.shape} onClick={() => onPick(key)}>
                  <ShapeIcon shape={key} />
                  <span>{name(key)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {groups.length === 0 && <p className={styles.note}>{t('customPart.noShape')}</p>}
      </div>
    </nav>
  );
}

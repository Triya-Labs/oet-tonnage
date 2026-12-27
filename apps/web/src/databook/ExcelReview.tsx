// What a workbook would change (ADR-0125): a summary, every difference as a line, and one button to take it over.
import { useMemo } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type Column } from '../components/table';
import dialog from '../package/Dialog.module.css';
import styles from './DataBook.module.css';
import type { ExcelLine, ExcelReview as Review } from './excel';
import type { BookScope } from './layers';

/** Lines drawn; the summary counts all of them. */
const SHOWN = 500;

const text = (
  id: Exclude<keyof ExcelLine, 'problem'>,
  header: string,
  width: number,
  numeric = false,
): Column<ExcelLine> => ({
  kind: numeric ? 'number' : 'text',
  id,
  header,
  width,
  get: (l) => l[id] ?? null,
  format: (_v, l) => l[id] || '',
});

function reviewSummary(r: Review): string[] {
  const many = (key: 'changed' | 'added' | 'problems', n: number) =>
    n === 0 ? [] : [t(`dataBook.excel.sum.${key}.${n === 1 ? 'one' : 'other'}` as const, { count: n })];
  return [
    ...many('changed', r.changed),
    ...many('added', r.added),
    ...r.company.map((c) => t('dataBook.excel.sum.company', { name: c.name, count: c.rows })),
    ...many('problems', r.problems),
    ...(r.unknown.length > 0 ? [t('dataBook.excel.sum.sheets', { names: r.unknown.join(', ') })] : []),
  ];
}

export function ExcelReview({
  file,
  review,
  scope,
  onUse,
  onCancel,
}: {
  file: string;
  review: Review;
  scope: BookScope;
  onUse: () => void;
  onCancel: () => void;
}) {
  const columns = useMemo(
    () => [
      text('table', t('dataBook.excel.col.table'), 190),
      text('row', t('dataBook.excel.col.row'), 150),
      text('column', t('dataBook.excel.col.value'), 210),
      text('now', t('dataBook.excel.col.now'), 100, true),
      text('file', t('dataBook.excel.col.file'), 120, true),
      text('note', t('dataBook.excel.col.note'), 300),
    ],
    [],
  );
  const useful = review.changed + review.added + review.company.length > 0;
  const rest = review.lines.length - SHOWN;
  const title = t('dataBook.excel.review', { file });
  return (
    <section className={styles.view} aria-label={title} data-testid="excel-review">
      <div className={styles.top}>
        <div className={styles.about}>
          <h3 className={styles.tableTitle}>{title}</h3>
          <p className={styles.source}>
            {useful
              ? t(scope === 'project' ? 'dataBook.excel.reviewProject' : 'dataBook.excel.reviewAll')
              : review.problems === 0
                ? t('dataBook.excel.nothing')
                : ''}
          </p>
        </div>
      </div>
      <div className={styles.bar} data-tone={useful ? 'mine' : undefined}>
        <span className={styles.barText} role="status">
          {reviewSummary(review).join(' ')}
        </span>
        <span className={styles.barActions}>
          {useful && (
            <button type="button" className={dialog.primary} onClick={onUse}>
              {t('dataBook.excel.use')}
            </button>
          )}
          <button type="button" className={dialog.secondary} onClick={onCancel}>
            {t(useful ? 'dataBook.excel.cancel' : 'dataBook.close')}
          </button>
        </span>
      </div>
      {review.lines.length > 0 && (
        <div className={styles.grid}>
          <EditableTable<ExcelLine>
            label={title}
            columns={columns}
            rows={review.lines.slice(0, SHOWN)}
            getRowId={(l) => l.id}
          />
        </div>
      )}
      {rest > 0 && <p className={styles.notice}>{t('dataBook.excel.more', { count: rest })}</p>}
    </section>
  );
}

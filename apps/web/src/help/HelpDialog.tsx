// In-app help (M8 item H): a dialog with a topic list and one page per topic, all from strings (./strings.en.ts),
// so it works offline and in every style. Opened from the top bar (at the page of the active tab), from Home and
// from the editor; Escape closes it and focus returns to the opener (Dialog).
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { ISSUES_URL } from '../home/HomeScreen';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { useHelpStore } from './store';
import { HELP_GROUPS, HELP_TOPICS, topicById, type HelpTopic } from './topics';
import { parseHelpText } from './format';
import styles from './HelpDialog.module.css';

export const README_URL = 'https://github.com/Triya-Labs/oet-tonnage#readme';

const matches = (topic: HelpTopic, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return `${t(topic.title)} ${topic.summary ? t(topic.summary) : ''} ${t(topic.body)}`
    .toLowerCase()
    .includes(q);
};

function Page({ topic }: { topic: HelpTopic }) {
  const blocks = useMemo(() => parseHelpText(t(topic.body)), [topic]);
  return (
    <article className={styles.page} aria-labelledby="help-page-title" data-testid="help-page">
      <h3 id="help-page-title" className={styles.pageTitle}>
        {t(topic.title)}
      </h3>
      {topic.summary && <p className={styles.summary}>{t(topic.summary)}</p>}
      {blocks.map((b, i) =>
        b.kind === 'list' ? (
          <ul key={i} className={styles.list}>
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className={styles.text}>
            {b.text}
          </p>
        ),
      )}
    </article>
  );
}

export function HelpDialog() {
  const topicId = useHelpStore((s) => s.topic);
  const setTopic = useHelpStore((s) => s.setTopic);
  const close = useHelpStore((s) => s.closeHelp);
  const [query, setQuery] = useState('');
  const searchId = useId();
  if (topicId === null) return null;
  const current = topicById(topicId);
  const shown = HELP_TOPICS.filter((x) => matches(x, query));
  return (
    <Dialog
      title={t('help.title')}
      onClose={close}
      size="wide"
      testId="help-dialog"
      footer={
        <>
          <span className={dialog.footerNote}>{t('help.offline')}</span>
          <a className={styles.link} href={README_URL} target="_blank" rel="noopener noreferrer">
            {t('help.footer.readme')}
          </a>
          <a className={styles.link} href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
            {t('help.footer.issue')}
          </a>
          <button type="button" className={dialog.primary} onClick={close}>
            {t('help.close')}
          </button>
        </>
      }
    >
      <div className={styles.layout}>
        <nav className={styles.nav} aria-label={t('help.nav')}>
          <label className={styles.filter} htmlFor={searchId}>
            <span className={styles.visuallyHidden}>{t('help.search')}</span>
            <input
              id={searchId}
              type="search"
              placeholder={t('help.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {shown.length === 0 && <p className={styles.empty}>{t('help.noTopic', { query: query.trim() })}</p>}
          {HELP_GROUPS.map((group) => {
            const items = shown.filter((x) => x.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-labelledby={`help-group-${group}`}>
                <h3 id={`help-group-${group}`} className={styles.group}>
                  {t(`help.group.${group}`)}
                </h3>
                <ul className={styles.topics}>
                  {items.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        className={styles.topic}
                        aria-current={x.id === topicId ? 'page' : undefined}
                        onClick={() => setTopic(x.id)}
                      >
                        {t(x.title)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </nav>
        <Page topic={current} />
      </div>
    </Dialog>
  );
}

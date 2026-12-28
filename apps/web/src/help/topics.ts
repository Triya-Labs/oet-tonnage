// The help topics, in reading order. Titles and summaries of the tab pages are the existing `tab.*` and
// `tabHint.*` strings, so a renamed tab renames its help page; the text is in ./strings.en.ts.
import type { StringKey } from '../app/i18n';
import type { EditorTab } from '../store/project';

export type HelpGroup = 'start' | 'tabs' | 'work' | 'outputs';

export const HELP_GROUPS: readonly HelpGroup[] = ['start', 'tabs', 'work', 'outputs'];

const GENERAL_TOPICS = [
  'start',
  'projects',
  'equipmentList',
  'weights',
  'maturity',
  'dataBook',
  'tables',
  'units',
  'helper',
  'reports',
  'cost',
  'revisions',
  'packages',
  'library',
  'offline',
] as const;
type GeneralTopic = (typeof GENERAL_TOPICS)[number];

export type HelpTopicId = GeneralTopic | `tab-${EditorTab}`;

export const HELP_START_TOPIC: HelpTopicId = 'start';

export interface HelpTopic {
  id: HelpTopicId;
  group: HelpGroup;
  /** Title and the one-line summary shown under it (tab pages only). */
  title: StringKey;
  summary?: StringKey;
  body: StringKey;
}

/** Tabs in the order the editor lists them (an equipment shows the subset that applies to it). */
export const HELP_TABS: readonly EditorTab[] = [
  'elements',
  'custom',
  'exchanger',
  'tank',
  'nozzles',
  'supports',
  'internals',
  'piping',
  'platforms',
  'insulation',
  'attachments',
  'settings',
];

const GROUP_OF: Record<GeneralTopic, HelpGroup> = {
  start: 'start',
  projects: 'start',
  equipmentList: 'start',
  weights: 'start',
  maturity: 'start',
  dataBook: 'work',
  tables: 'work',
  units: 'work',
  helper: 'work',
  reports: 'outputs',
  cost: 'outputs',
  revisions: 'outputs',
  packages: 'outputs',
  library: 'outputs',
  offline: 'outputs',
};

const general = (id: GeneralTopic): HelpTopic => ({
  id,
  group: GROUP_OF[id],
  title: `help.${id}.title`,
  body: `help.${id}.body`,
});

const tab = (id: EditorTab): HelpTopic => ({
  id: `tab-${id}`,
  group: 'tabs',
  title: `tab.${id}`,
  summary: `tabHint.${id}`,
  body: `help.tab.${id}.body`,
});

export const HELP_TOPICS: readonly HelpTopic[] = [
  ...GENERAL_TOPICS.filter((id) => GROUP_OF[id] === 'start').map(general),
  ...HELP_TABS.map(tab),
  ...GENERAL_TOPICS.filter((id) => GROUP_OF[id] === 'work').map(general),
  ...GENERAL_TOPICS.filter((id) => GROUP_OF[id] === 'outputs').map(general),
];

export const topicById = (id: HelpTopicId): HelpTopic => {
  const found = HELP_TOPICS.find((x) => x.id === id);
  if (!found) throw new Error(`Unknown help topic "${id}"`);
  return found;
};

/** The help page of a tab; the editor opens Help here. */
export const helpTopicForTab = (tabId: EditorTab): HelpTopicId => `tab-${tabId}`;

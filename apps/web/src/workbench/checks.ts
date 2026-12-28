// The one list of checks of an equipment (PRD Q31, ADR-0120): the kernel's errors and warnings from every tab,
// what the tables refuse, pasted cells that were not understood, and what has not been entered yet.
import { usualItems, type Diagnostic, type Equipment, type EquipmentResult } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { sameData, tabData, type TableChecks } from '../store/checks';
import { tabsFor, type EditorTab } from '../store/project';

export type CheckLevel = 'error' | 'warning' | 'open';

export interface Check {
  key: string;
  level: CheckLevel;
  tab: EditorTab;
  message: string;
  /** Row number in the tab's table, when known. */
  row?: number;
  /** The row to highlight in the tab. */
  rowId?: string;
  /** Opens the list of attachments and internals instead of a tab. */
  catalogue?: true;
  /** A pasted cell the user can accept as it is. */
  accept?: { rowId: string; columnId: string };
}

const SECTION_TAB: Readonly<Record<string, EditorTab>> = {
  nozzles: 'nozzles',
  supports: 'supports',
  internals: 'internals',
  piping: 'piping',
  platforms: 'platforms',
  insulation: 'insulation',
  lining: 'insulation',
  attachments: 'attachments',
  settings: 'settings',
  settingsOverride: 'settings',
  formDefaultsOverride: 'settings',
  allowanceOverride: 'settings',
  scoped: 'settings',
};
const LISTS = [
  'nozzles',
  'supports',
  'internals',
  'piping',
  'platforms',
  'insulation',
  'lining',
  'attachments',
] as const;

/** The tab where a kernel diagnostic is put right: by its path, else by the item it names, else the body. */
export function diagnosticPlace(
  d: Diagnostic,
  e: Equipment,
): { tab: EditorTab; row?: number; rowId?: string } {
  const tabs = tabsFor(e);
  const [head = '', second = '', third = ''] = (d.path ?? '').split('.');
  const at = (tab: EditorTab, rows?: readonly { id: string }[], index?: number) => {
    const item = index !== undefined && Number.isInteger(index) ? rows?.[index] : undefined;
    return item ? { tab, row: index! + 1, rowId: item.id } : { tab };
  };
  const list = LISTS.find((l) => l === head);
  if (list) return at(SECTION_TAB[list]!, e[list], second === '' ? undefined : Number(second));
  if (SECTION_TAB[head]) return { tab: SECTION_TAB[head] };
  if (head === 'body' && second === 'sphere') return { tab: 'supports' };
  if (head === 'body' && second === 'elements' && 'elements' in e.body)
    return at('elements', e.body.elements, third === '' ? undefined : Number(third));
  if (head === 'body' && second === 'jackets') return { tab: tabs[0]! };
  if (head === 'body' && tabs.includes('exchanger')) return { tab: 'exchanger' };
  if (d.sourceId) {
    // A line or primitive id starts with the id of its item (`<nozzle>:nozzle`).
    const from = (x: { id: string }) => d.sourceId!.startsWith(x.id);
    for (const l of LISTS) {
      const i = e[l].findIndex(from);
      if (i >= 0) return at(SECTION_TAB[l]!, e[l], i);
    }
    if ('elements' in e.body) return at('elements', e.body.elements, e.body.elements.findIndex(from));
  }
  return { tab: tabs[0]! };
}

/** Usual items named in the one line about them. */
const NAMED = 3;

/** Nozzles and supports every vessel, exchanger and tank has; the weight is short until they are entered. */
function notEntered(e: Equipment): Check[] {
  const out: Check[] = [];
  const add = (tab: EditorTab, message: StringKey) =>
    out.push({ key: `open|${tab}`, level: 'open', tab, message: t(message) });
  const { body } = e;
  if (body.kind === 'custom') return out;
  if (e.nozzles.length === 0) add('nozzles', 'checks.noNozzles');
  if (body.kind === 'vessel' || body.kind === 'exchanger') {
    const carried =
      e.supports.length > 0 ||
      body.elements.some((x) => x.type === 'skirt') ||
      ('sphere' in body && body.sphere);
    if (!carried) add('supports', 'checks.noSupports');
  }
  // One line for all of them: a new column has fifteen, and a count of fifteen would drown the rest.
  const open = usualItems(e).filter((u) => u.state === 'open');
  if (open.length > 0) {
    const names = open.slice(0, NAMED).map((u) => t(`catalogue.item.${u.item.key}`));
    const list = names.join('; ');
    const message = tf('checks.usualOpen', {
      list: open.length > NAMED ? tf('checks.usualMore', { list, n: open.length - NAMED }) : list,
    });
    out.push({ key: 'open|usual', level: 'open', tab: 'attachments', message, catalogue: true });
  }
  return out;
}

export function equipmentChecks(
  e: Equipment,
  result: EquipmentResult | null,
  tables: readonly TableChecks[],
  activeTab: EditorTab,
): Check[] {
  const out = new Map<string, Check>();
  const add = (c: Omit<Check, 'key'>) => {
    const key = `${c.level}|${c.tab}|${c.rowId ?? ''}|${c.message}`;
    if (!out.has(key)) out.set(key, { ...c, key });
  };
  const kernelMessages = new Set<string>();
  const kernelCells = new Set<string>();
  for (const d of result?.diagnostics ?? []) {
    if (d.severity === 'info') continue;
    kernelMessages.add(d.message);
    const place = diagnosticPlace(d, e);
    if (place.rowId) kernelCells.add(`${place.rowId}|${d.path?.split('.').pop() ?? ''}`);
    add({ level: d.severity, message: d.message, ...place });
  }
  const text = JSON.stringify(e);
  for (const table of tables) {
    if (table.equipmentId !== e.id) continue;
    // A closed tab's cells were checked against rows that may have changed since (undo, a new diameter).
    if (table.tab === activeTab || sameData(table.data, tabData(e, table.tab))) {
      for (const c of table.cells) {
        // Tables show the kernel's messages on their cells, some in their own words; those are in the list already.
        if (kernelMessages.has(c.message) || kernelCells.has(`${c.rowId}|${c.columnId}`)) continue;
        add({
          level: 'error',
          tab: table.tab,
          row: c.row,
          rowId: c.rowId,
          message: `${c.column}: ${c.message}`,
        });
      }
    }
    for (const u of table.unread) {
      // Undoing the paste, or deleting the row, settles the cell.
      if (u.rowId.includes('-') && !text.includes(u.rowId)) continue;
      add({
        level: 'warning',
        tab: table.tab,
        rowId: u.rowId,
        message: tf('checks.unread', { column: u.column, text: u.text }),
        accept: { rowId: u.rowId, columnId: u.columnId },
      });
    }
  }
  for (const c of notEntered(e)) out.set(c.key, c);
  const order: Record<CheckLevel, number> = { error: 0, warning: 1, open: 2 };
  return [...out.values()].sort((a, b) => order[a.level] - order[b.level]);
}

export const countChecks = (checks: readonly Check[]): Record<CheckLevel, number> => {
  const n = { error: 0, warning: 0, open: 0 };
  for (const c of checks) n[c.level] += 1;
  return n;
};

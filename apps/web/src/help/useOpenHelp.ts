import { useCallback } from 'react';
import { selectDoc, selectEquipment, tabsFor, useProjectStore, type EditorTab } from '../store/project';
import { useUiStore } from '../store/ui';
import { useHelpStore } from './store';
import { helpTopicForTab } from './topics';

/**
 * Opens Help at the page of the tab the editor is showing, or at the first-steps page when no editor is on
 * screen (no project open, or Home shown over it).
 */
export function useOpenHelp(): () => void {
  const openHelp = useHelpStore((s) => s.openHelp);
  const hasEditor = useProjectStore((s) => selectDoc(s) !== null);
  const homeOpen = useUiStore((s) => s.homeOpen);
  const equipment = useProjectStore(selectEquipment);
  const storedTab = useProjectStore((s) => s.activeTab);
  return useCallback(() => {
    if (!hasEditor || homeOpen || !equipment) return openHelp();
    const tabs = tabsFor(equipment);
    // The editor falls back to the first tab when the stored one does not exist for this equipment.
    const tab: EditorTab = tabs.includes(storedTab) ? storedTab : (tabs[0] ?? 'elements');
    openHelp(helpTopicForTab(tab));
  }, [openHelp, hasEditor, homeOpen, equipment, storedTab]);
}

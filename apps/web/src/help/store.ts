// Help dialog state. Kept apart from store/ui.ts (nothing here is persisted): it holds whether Help is open and
// which topic it shows.
import { create } from 'zustand';
import { HELP_START_TOPIC, type HelpTopicId } from './topics';

interface HelpState {
  /** The topic shown while Help is open, or null when it is closed. */
  topic: HelpTopicId | null;
  openHelp: (topic?: HelpTopicId) => void;
  setTopic: (topic: HelpTopicId) => void;
  closeHelp: () => void;
}

export const useHelpStore = create<HelpState>()((set) => ({
  topic: null,
  openHelp: (topic = HELP_START_TOPIC) => set({ topic }),
  setTopic: (topic) => set({ topic }),
  closeHelp: () => set({ topic: null }),
}));

// Multi-tab presence (PRD §21, ADR-0031): the same project open in two tabs is last-writer-wins, so each tab
// says which project it has open on a BroadcastChannel and shows a warning while another tab has the same
// one. A tab also announces its saves, so the other can offer to reload what was just written.
import { create } from 'zustand';
import { selectDoc, useProjectStore } from './project';
import { useSessionStore } from './session';

export const TAB_CHANNEL = 'tonnage-tabs';

type Message =
  | { type: 'hello'; tab: string; project: string | null }
  | { type: 'here'; tab: string; project: string | null }
  | { type: 'bye'; tab: string }
  | { type: 'saved'; tab: string; project: string; at: string };

/** The part of `BroadcastChannel` used. */
export interface TabChannel {
  postMessage: (data: unknown) => void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close: () => void;
}

export interface TabsState {
  /** Other tabs with the open project open. */
  othersOpen: number;
  /** ISO time another tab last saved the open project. */
  savedElsewhereAt: string | undefined;
  clearSavedElsewhere: () => void;
}

export const useTabsStore = create<TabsState>()((set) => ({
  othersOpen: 0,
  savedElsewhereAt: undefined,
  clearSavedElsewhere: () => set({ savedElsewhereAt: undefined }),
}));

const isMessage = (d: unknown): d is Message =>
  typeof d === 'object' &&
  d !== null &&
  typeof (d as { type?: unknown }).type === 'string' &&
  typeof (d as { tab?: unknown }).tab === 'string';

export interface TabPresenceOptions {
  createChannel?: () => TabChannel | undefined;
  tabId?: string;
}

const defaultChannel = (): TabChannel | undefined =>
  // A BroadcastChannel delivers MessageEvents, of which only `data` is read.
  typeof BroadcastChannel === 'function'
    ? (new BroadcastChannel(TAB_CHANNEL) as unknown as TabChannel)
    : undefined;

/** Starts announcing this tab's project; returns a stop function. */
export function startTabPresence({
  createChannel = defaultChannel,
  tabId = crypto.randomUUID(),
}: TabPresenceOptions = {}): () => void {
  useTabsStore.setState({ othersOpen: 0, savedElsewhereAt: undefined });
  const channel = createChannel();
  if (!channel) return () => {};
  /** Other tab → the project it has open. */
  const peers = new Map<string, string | null>();
  const mine = () => selectDoc(useProjectStore.getState())?.id ?? null;
  const post = (m: Message) => channel.postMessage(m);
  const recount = () => {
    const id = mine();
    let n = 0;
    if (id !== null) for (const p of peers.values()) if (p === id) n++;
    useTabsStore.setState({ othersOpen: n });
  };

  channel.onmessage = (e) => {
    const m = e.data;
    if (!isMessage(m) || m.tab === tabId) return;
    switch (m.type) {
      case 'hello':
        peers.set(m.tab, m.project);
        post({ type: 'here', tab: tabId, project: mine() });
        break;
      case 'here':
        peers.set(m.tab, m.project);
        break;
      case 'bye':
        peers.delete(m.tab);
        break;
      case 'saved':
        peers.set(m.tab, m.project);
        if (m.project === mine()) useTabsStore.setState({ savedElsewhereAt: m.at });
        break;
    }
    recount();
  };

  let current = mine();
  post({ type: 'hello', tab: tabId, project: current });
  const offProject = useProjectStore.subscribe(() => {
    const id = mine();
    if (id === current) return;
    current = id;
    useTabsStore.setState({ savedElsewhereAt: undefined });
    post({ type: 'hello', tab: tabId, project: id });
    recount();
  });
  const offSession = useSessionStore.subscribe((s, prev) => {
    const id = mine();
    if (s.lastSavedAt && s.lastSavedAt !== prev.lastSavedAt && id !== null)
      post({ type: 'saved', tab: tabId, project: id, at: s.lastSavedAt });
  });
  const bye = () => post({ type: 'bye', tab: tabId });
  if (typeof window !== 'undefined') window.addEventListener('pagehide', bye);

  return () => {
    offProject();
    offSession();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', bye);
    bye();
    channel.close();
  };
}

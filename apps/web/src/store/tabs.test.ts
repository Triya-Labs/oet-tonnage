import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configureProjectStore, useProjectStore } from './project';
import { useSessionStore } from './session';
import { startTabPresence, useTabsStore, type TabChannel } from './tabs';

/** A BroadcastChannel stand-in: messages reach every other member of the bus, never the sender. */
function createBus() {
  const members = new Set<TabChannel>();
  return () => {
    const ch: TabChannel = {
      onmessage: null,
      postMessage: (data) => {
        for (const m of members) if (m !== ch) queueMicrotask(() => m.onmessage?.({ data }));
      },
      close: () => members.delete(ch),
    };
    members.add(ch);
    return ch;
  };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const PROJECT = '0190a1b2-0000-7000-8000-000000000001';
const OTHER = '0190a1b2-0000-7000-8000-000000000099';

let stops: (() => void)[] = [];
beforeEach(() => {
  let n = 0;
  configureProjectStore({
    now: () => Date.parse('2026-12-01T10:00:00Z'),
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  useProjectStore.getState().close();
});
afterEach(() => {
  stops.forEach((s) => s());
  stops = [];
});

describe('multi-tab warning (PRD §21: last writer wins, with a visible warning)', () => {
  it('counts other tabs with the same project open, and forgets a tab that closes', async () => {
    const bus = createBus();
    // This tab is the app; the others are simulated peers on the same bus.
    stops.push(startTabPresence({ createChannel: bus, tabId: 'me' }));
    const peer = bus();
    const seen: unknown[] = [];
    peer.onmessage = (e) => seen.push(e.data);
    useProjectStore.getState().newProject('Alpha');
    await settle();
    expect(seen).toContainEqual({ type: 'hello', tab: 'me', project: PROJECT });
    expect(useTabsStore.getState().othersOpen).toBe(0);

    peer.postMessage({ type: 'hello', tab: 'p1', project: PROJECT });
    await settle();
    expect(useTabsStore.getState().othersOpen).toBe(1);
    // Answered, so the newcomer learns of this tab too.
    expect(seen).toContainEqual({ type: 'here', tab: 'me', project: PROJECT });

    peer.postMessage({ type: 'here', tab: 'p2', project: OTHER });
    await settle();
    expect(useTabsStore.getState().othersOpen).toBe(1);
    peer.postMessage({ type: 'bye', tab: 'p1' });
    await settle();
    expect(useTabsStore.getState().othersOpen).toBe(0);
  });

  it('two app tabs with the same project both warn', async () => {
    const bus = createBus();
    stops.push(startTabPresence({ createChannel: bus, tabId: 'a' }));
    useProjectStore.getState().newProject('Alpha');
    await settle();
    // A second app instance on the same bus, on the same project.
    const b = bus();
    const fromB: unknown[] = [];
    b.onmessage = (e) => fromB.push(e.data);
    b.postMessage({ type: 'hello', tab: 'b', project: PROJECT });
    await settle();
    expect(fromB).toContainEqual({ type: 'here', tab: 'a', project: PROJECT });
    expect(useTabsStore.getState().othersOpen).toBe(1);
  });

  it('tells this tab when another tab saved the same project, and announces its own saves', async () => {
    const bus = createBus();
    stops.push(startTabPresence({ createChannel: bus, tabId: 'me' }));
    const peer = bus();
    const seen: unknown[] = [];
    peer.onmessage = (e) => seen.push(e.data);
    useProjectStore.getState().newProject('Alpha');
    await settle();
    peer.postMessage({ type: 'saved', tab: 'p1', project: OTHER, at: '2026-12-01T10:01:00.000Z' });
    await settle();
    expect(useTabsStore.getState().savedElsewhereAt).toBeUndefined();
    peer.postMessage({ type: 'saved', tab: 'p1', project: PROJECT, at: '2026-12-01T10:02:00.000Z' });
    await settle();
    expect(useTabsStore.getState().savedElsewhereAt).toBe('2026-12-01T10:02:00.000Z');

    useSessionStore.setState({ lastSavedAt: '2026-12-01T10:03:00.000Z' });
    await settle();
    expect(seen).toContainEqual({
      type: 'saved',
      tab: 'me',
      project: PROJECT,
      at: '2026-12-01T10:03:00.000Z',
    });

    useTabsStore.getState().clearSavedElsewhere();
    expect(useTabsStore.getState().savedElsewhereAt).toBeUndefined();
  });

  it('says goodbye when stopped and does nothing without BroadcastChannel', async () => {
    const bus = createBus();
    const stop = startTabPresence({ createChannel: bus, tabId: 'me' });
    const peer = bus();
    const seen: unknown[] = [];
    peer.onmessage = (e) => seen.push(e.data);
    stop();
    await settle();
    expect(seen).toContainEqual({ type: 'bye', tab: 'me' });
    const noop = startTabPresence({ createChannel: () => undefined, tabId: 'x' });
    noop();
  });
});

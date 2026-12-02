import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../app/i18n';
import { EDITOR_TABS } from '../store/project';
import { HelpDialog } from './HelpDialog';
import { parseHelpText } from './format';
import { useHelpStore } from './store';
import { HELP_START_TOPIC, HELP_TOPICS, helpTopicForTab, topicById } from './topics';

beforeEach(() => useHelpStore.setState({ topic: null }));
afterEach(cleanup);

describe('help topics', () => {
  it('has a page for every editor tab', () => {
    for (const tab of EDITOR_TABS) expect(topicById(helpTopicForTab(tab)).group).toBe('tabs');
  });

  it('has unique ids, and every title, summary and body is a defined string', () => {
    const ids = HELP_TOPICS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(HELP_START_TOPIC);
    for (const topic of HELP_TOPICS) {
      expect(t(topic.title).trim(), topic.id).not.toBe('');
      if (topic.summary) expect(t(topic.summary).trim(), topic.id).not.toBe('');
      expect(t(topic.body).trim().length, topic.id).toBeGreaterThan(40);
    }
  });

  it('keeps to the copy rules: no exclamation marks, no unreplaced placeholders', () => {
    for (const topic of HELP_TOPICS) {
      const text = t(topic.body);
      expect(text, topic.id).not.toContain('!');
      expect(text, topic.id).not.toMatch(/\{[a-zA-Z]+\}/);
    }
  });
});

describe('parseHelpText', () => {
  it('splits paragraphs and bullet lists', () => {
    expect(parseHelpText('One\nline.\n\n- a\n- b\n\nLast.')).toEqual([
      { kind: 'text', text: 'One line.' },
      { kind: 'list', items: ['a', 'b'] },
      { kind: 'text', text: 'Last.' },
    ]);
  });

  it('treats a paragraph that mixes prose and dashes as prose', () => {
    expect(parseHelpText('Intro\n- not a list')).toEqual([{ kind: 'text', text: 'Intro - not a list' }]);
  });
});

describe('HelpDialog', () => {
  it('renders nothing while closed', () => {
    render(<HelpDialog />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens at the requested topic, switches topics and filters the list', () => {
    render(<HelpDialog />);
    act(() => useHelpStore.getState().openHelp('tab-nozzles'));
    const dialog = screen.getByRole('dialog', { name: 'Help' });
    const nav = within(dialog).getByRole('navigation', { name: 'Help topics' });
    expect(within(dialog).getByRole('heading', { name: 'Nozzles', level: 3 })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Nozzles' }).getAttribute('aria-current')).toBe('page');

    fireEvent.click(within(nav).getByRole('button', { name: 'Reading the weights' }));
    expect(within(dialog).getByRole('heading', { name: 'Reading the weights', level: 3 })).toBeTruthy();
    expect(within(dialog).getByText(/Modelled: what the model contains/)).toBeTruthy();

    fireEvent.change(within(nav).getByRole('searchbox'), { target: { value: 'saddles' } });
    expect(within(nav).getByRole('button', { name: 'Supports' })).toBeTruthy();
    expect(within(nav).queryByRole('button', { name: 'Nozzles' })).toBeNull();
    fireEvent.change(within(nav).getByRole('searchbox'), { target: { value: 'zzzz-nothing' } });
    expect(within(nav).getByText('No topic matches "zzzz-nothing".')).toBeTruthy();
  });

  it('closes from the Close button', () => {
    render(<HelpDialog />);
    act(() => useHelpStore.getState().openHelp());
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(useHelpStore.getState().topic).toBeNull();
  });
});

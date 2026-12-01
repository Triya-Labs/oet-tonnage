// The 60-second tour (PRD §22 First run): six steps, each pointing at a piece of the workbench by selector.
// A step whose target is not on screen (e.g. the live panel drawer at laptop widths) uses the next selector.
import type { StringKey } from '../app/i18n';

export interface TourStep {
  id: string;
  /** Candidate selectors, first one that is visible wins. */
  targets: readonly string[];
  title: StringKey;
  body: StringKey;
}

export const TOUR_STEPS: readonly TourStep[] = [
  { id: 'tree', targets: ['#project-tree'], title: 'tour.tree.title', body: 'tour.tree.body' },
  { id: 'tabs', targets: ['[role="tablist"]'], title: 'tour.tabs.title', body: 'tour.tabs.body' },
  {
    id: 'weights',
    targets: ['#live-panel', '[data-testid="totals-strip"]'],
    title: 'tour.weights.title',
    body: 'tour.weights.body',
  },
  {
    id: 'outputs',
    targets: ['header [aria-haspopup="menu"]'],
    title: 'tour.outputs.title',
    body: 'tour.outputs.body',
  },
  {
    id: 'settings',
    targets: ['[data-tour="settings"]'],
    title: 'tour.settings.title',
    body: 'tour.settings.body',
  },
  { id: 'home', targets: ['[data-testid="home-toggle"]'], title: 'tour.home.title', body: 'tour.home.body' },
];

/** The first element of `step.targets` that takes up space on screen, or null. */
export function findTarget(step: TourStep, root: ParentNode = document): HTMLElement | null {
  // jsdom does no layout (everything measures 0): there "rendered at all" has to do.
  const noLayout = document.documentElement.getBoundingClientRect().width === 0;
  for (const selector of step.targets) {
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      const r = el.getBoundingClientRect();
      if (noLayout || (r.width > 0 && r.height > 0)) return el;
    }
  }
  return null;
}

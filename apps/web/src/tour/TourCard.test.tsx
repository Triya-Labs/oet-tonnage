import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../store/ui';
import { TOUR_STEPS, findTarget } from './steps';
import { TourCard } from './TourCard';

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({ tourDone: false, tourStep: null, homeOpen: false });
  document.body.insertAdjacentHTML(
    'beforeend',
    `<nav id="project-tree"></nav><div role="tablist"></div><div data-testid="totals-strip"></div>
     <header><button aria-haspopup="menu">Package</button><button data-tour="settings">Settings</button>
     <button data-testid="home-toggle">Projects</button></header>`,
  );
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('tour steps', () => {
  it('has six steps, each resolvable to an element of the workbench', () => {
    expect(TOUR_STEPS).toHaveLength(6);
    for (const s of TOUR_STEPS) expect(findTarget(s), s.id).not.toBeNull();
  });
});

describe('TourCard', () => {
  it('shows nothing until the tour starts', () => {
    render(<TourCard />);
    expect(screen.queryByTestId('tour-card')).toBeNull();
  });

  it('walks the steps, outlining each target, and marks the tour seen at the end', () => {
    render(<TourCard />);
    act(() => useUiStore.getState().startTour());
    expect(screen.getByText('Step 1 of 6')).toBeTruthy();
    expect(document.getElementById('project-tree')!.getAttribute('data-tour-active')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 6')).toBeTruthy();
    expect(document.getElementById('project-tree')!.hasAttribute('data-tour-active')).toBe(false);
    expect(document.querySelector('[role="tablist"]')!.getAttribute('data-tour-active')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Step 1 of 6')).toBeTruthy();

    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 6 of 6')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('tour-card')).toBeNull();
    expect(useUiStore.getState().tourDone).toBe(true);
    expect(document.querySelector('[data-tour-active]')).toBeNull();
  });

  it('is dismissible with Skip and with Escape', () => {
    render(<TourCard />);
    act(() => useUiStore.getState().startTour());
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(useUiStore.getState()).toMatchObject({ tourStep: null, tourDone: true });
    act(() => useUiStore.setState({ tourDone: false }));
    act(() => useUiStore.getState().startTour());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUiStore.getState().tourStep).toBeNull();
  });
});

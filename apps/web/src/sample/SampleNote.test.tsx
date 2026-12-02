import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_PROJECT_NAME } from './name';
import { SampleNote } from './SampleNote';
import { setNotesHidden } from './notesVisibility';

beforeEach(() => setNotesHidden(false));
afterEach(cleanup);

describe('SampleNote', () => {
  it('shows the note of the active tab on the sample and can be hidden for the session', () => {
    render(<SampleNote projectName={SAMPLE_PROJECT_NAME} tag="V-101" tab="elements" />);
    expect(screen.getByTestId('sample-note').textContent).toMatch(/Horizontal drum/);
    fireEvent.click(screen.getByRole('button', { name: 'Hide sample notes' }));
    expect(screen.getByTestId('sample-note').textContent).not.toMatch(/Horizontal drum/);
    fireEvent.click(screen.getByRole('button', { name: 'Show sample notes' }));
    expect(screen.getByTestId('sample-note').textContent).toMatch(/Horizontal drum/);
  });

  it('renders nothing on a tab without a note or in another project', () => {
    const { container, rerender } = render(
      <SampleNote projectName={SAMPLE_PROJECT_NAME} tag="V-101" tab="settings" />,
    );
    expect(container.innerHTML).toBe('');
    rerender(<SampleNote projectName="My plant" tag="V-101" tab="elements" />);
    expect(container.innerHTML).toBe('');
  });
});

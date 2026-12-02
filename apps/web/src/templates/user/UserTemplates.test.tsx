// The Save as template dialog and the "My templates" form (ADR-0095), against a real (fake-indexeddb) store.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QuickStartDialog } from '../../builders/QuickStartDialog';
import { useEvaluationStore } from '../../store/evaluation';
import { configureProjectStore, useProjectStore } from '../../store/project';
import { useUiStore } from '../../store/ui';
import {
  startUserTemplates,
  useUserTemplatesStore,
  type UserTemplatesService,
} from '../../store/userTemplates';
import { SaveTemplateButton } from './SaveTemplateButton';

const p = () => useProjectStore.getState();
let svc: UserTemplatesService | undefined;
let n = 0;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  n = 0x500;
  configureProjectStore({
    now: () => Date.parse('2026-12-02T10:00:00Z'),
    newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
  });
  p().close();
  useEvaluationStore.setState({ result: null, evaluated: null });
  svc = startUserTemplates({ createChannel: () => undefined });
  await svc.ready;
});
afterEach(() => {
  cleanup();
  svc?.stop();
  svc = undefined;
  useUiStore.setState({ quickStart: null });
});

describe('save as template, then start from it', () => {
  it('saves under a name, replaces on the same name, and creates equipment from it', async () => {
    p().newProject('P');
    const id = p().addEquipment();
    p().updateEquipment(id, {
      body: { kind: 'custom', lump: { fabrication: 1200 } },
      service: 'Feed',
      qty: 3,
    });
    const source = p().history!.present.equipment[0]!;

    const first = render(<SaveTemplateButton equipment={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    const dialog = screen.getByRole('dialog', { name: 'Save as template' });
    // Not evaluated here: the dialog says custom parts are not included.
    expect(within(dialog).getByText(/has not been evaluated yet/)).toBeTruthy();
    const name = within(dialog).getByRole('textbox', { name: 'Template name' }) as HTMLInputElement;
    expect(name.value).toBe(source.tag);
    fireEvent.change(name, { target: { value: ' ' } });
    expect(
      (within(dialog).getByRole('button', { name: 'Save template' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(name, { target: { value: 'Feed drum' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), {
      target: { value: '1200 kg lump' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(useUserTemplatesStore.getState().templates).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = useUserTemplatesStore.getState().templates[0]!;
    expect(saved).toMatchObject({ name: 'Feed drum', description: '1200 kg lump' });
    expect(saved.equipment).not.toHaveProperty('service');
    first.unmount();

    // The same name again replaces it (same id).
    render(<SaveTemplateButton equipment={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    const again = screen.getByRole('dialog', { name: 'Save as template' });
    fireEvent.change(within(again).getByRole('textbox', { name: 'Template name' }), {
      target: { value: 'feed DRUM' },
    });
    expect(within(again).getByText(/replaces it/)).toBeTruthy();
    fireEvent.click(within(again).getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(useUserTemplatesStore.getState().templates[0]!.name).toBe('feed DRUM'));
    expect(useUserTemplatesStore.getState().templates).toHaveLength(1);
    expect(useUserTemplatesStore.getState().templates[0]!.id).toBe(saved.id);
    cleanup();

    // New equipment from it.
    useUiStore.getState().openQuickStart(p().history!.present.subCategories[0]!.id);
    render(<QuickStartDialog />);
    const quick = screen.getByRole('dialog', { name: 'New equipment' });
    fireEvent.click(within(quick).getByRole('radio', { name: 'My templates' }));
    const form = screen.getByRole('dialog', { name: 'New equipment' });
    expect(within(form).getByRole('radio', { name: 'feed DRUM' })).toBeTruthy();
    expect(within(form).getByText(/Custom, Datasheet/)).toBeTruthy();
    const tag = within(form).getByRole('textbox', { name: 'Tag' }) as HTMLInputElement;
    expect(tag.value).toBe('EQ-2');
    fireEvent.change(tag, { target: { value: 'D-201' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create' }));
    const eq = p().history!.present.equipment;
    expect(eq).toHaveLength(2);
    expect(eq[1]).toMatchObject({
      tag: 'D-201',
      qty: 3,
      body: { kind: 'custom', lump: { fabrication: 1200 } },
    });
    expect(eq[1]!.id).not.toBe(eq[0]!.id);
    expect(eq[1]).not.toHaveProperty('service');
    expect(useUiStore.getState().quickStart).toBeNull();
  });

  it('says so when nothing is saved, and deletes only after a confirmation', async () => {
    p().newProject('P');
    useUiStore.getState().openQuickStart(p().history!.present.subCategories[0]!.id);
    render(<QuickStartDialog />);
    fireEvent.click(screen.getByRole('radio', { name: 'My templates' }));
    expect(screen.getByText(/No templates yet/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Delete template' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    const id = p().addEquipment();
    const eq = p().history!.present.equipment.find((x) => x.id === id)!;
    render(<SaveTemplateButton equipment={eq} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(useUserTemplatesStore.getState().templates).toHaveLength(1));
    cleanup();

    useUiStore.getState().openQuickStart(p().history!.present.subCategories[0]!.id);
    render(<QuickStartDialog />);
    fireEvent.click(screen.getByRole('radio', { name: 'My templates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(useUserTemplatesStore.getState().templates).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(useUserTemplatesStore.getState().templates).toHaveLength(0));
    expect(screen.getByText(/No templates yet/)).toBeTruthy();
  });
});

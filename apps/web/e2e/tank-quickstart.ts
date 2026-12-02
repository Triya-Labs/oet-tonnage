// Shared e2e helper: create a project and quick-start a tank (ADR-0077).
import { expect, type Page } from '@playwright/test';

export async function quickStartTank(
  page: Page,
  tag = 'T-101',
  fill: (dialog: ReturnType<Page['getByRole']>) => Promise<void> = async () => {},
) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Tank' }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await fill(dialog);
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

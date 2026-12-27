// M9 steps 1b and 1c (PRD Q32, ADR-0117, ADR-0118): one material choice sets the flanges, pipe and bolting and leaves
// the skirt in carbon steel; a nozzle list pasted in NB is read in NB, and a size that cannot be read is an error.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';
import { mainMaterialColumn, pasteNozzles } from './main-material-steps';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('one-material-sets-flanges-pipe-bolting-and-keeps-the-skirt-carbon-steel', async ({ page }) => {
  await mainMaterialColumn(page);
  const elements = page.getByRole('grid', { name: 'Elements' });
  await expect(elements.getByRole('row', { name: /Skirt/ })).toContainText('SA-516 Gr.70');
  await page.getByRole('tab', { name: /^Supports/ }).click();
  await expect(page.getByRole('grid', { name: 'Supports' }).getByRole('row').nth(1)).toContainText(
    'SA-516 Gr.70',
  );
  await page.getByRole('tab', { name: /^Settings/ }).click();
  const forms = page.getByRole('grid', { name: /material/i }).first();
  for (const spec of ['SA-240 316/316L', 'SA-182 F316L', 'SA-312 TP316L', 'SA-193 B8M'])
    await expect(forms).toContainText(spec);
  await expect(page.locator('[data-ui="status"]')).toContainText('0 warnings');
});

test('nozzle-sizes-pasted-in-nb-are-read-in-nb', async ({ page }) => {
  await newProject(page);
  await create(page, await openQuickStart(page, null, 'V-101'));
  const grid = await pasteNozzles(page);
  const nps = (row: number) => grid.locator(`[data-cell="${row}:2"]`);
  await expect(nps(0)).toHaveText('6');
  await expect(nps(1)).toHaveText('2');
  await expect(nps(2)).toHaveText('1.5');
  // 175 NB is not a size: the cell is open and reported, the nozzle is not weighed.
  await expect(nps(3)).toHaveText(/^—/);
  await expect(nps(3)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText(/"175 NB" is not a pipe size/)).toBeVisible();
  await expect(page.locator('[data-ui="status"]')).toContainText('1 error');
});

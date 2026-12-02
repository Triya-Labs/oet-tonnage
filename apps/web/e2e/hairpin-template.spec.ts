// M7 item 4 (ADR-0087): the Hairpin / double pipe template writes the hairpin-double-pipe reference case's three runs
// on the Piping/coils tab (inner pipe with return bend, flanges and bolted flange pairs; outer pipe round it with four
// closures; annulus nozzles and crossover); the kernel weighs them and fills the tube side and the annulus.
import { expect, test } from '@playwright/test';

test('hairpin-template-to-five-weights-and-both-sides', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Hairpin / double pipe', exact: true }).check({ force: true });
  await expect(dialog.getByRole('textbox', { name: /Leg length/ })).toHaveValue('6000');
  // An outer pipe no larger than the inner one is refused.
  await dialog.getByRole('textbox', { name: 'Outer pipe NPS' }).fill('2');
  await expect(dialog.getByText('The outer pipe must be larger than the inner pipe.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Outer pipe NPS' }).fill('4');
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('E-401');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();

  // hairpin-double-pipe/README.md: steel 293.6838 kg × 1.18 (Datasheet) = 346.547 kg; water on both sides
  // (0.027855197 + 0.066135297) m³ × 1000 = 93.9905 kg in operating and in each test → 440.537 kg.
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('weight-fabrication').locator('dd span').first()).toHaveText(/^0\.35|^347/);
  await expect(page.getByTestId('weight-operating').locator('dd span').first()).toHaveText(/^0\.44|^441/);
  await expect(page.getByTestId('weight-shopHydro').locator('dd span').first()).toHaveText(/^0\.44|^441/);

  // Liquids panel: shell side (annulus) 0.066 m³, tube side 0.028 m³.
  const liquids = page.getByTestId('liquids-panel');
  await expect(liquids.getByTestId('liquids-full-volume')).toContainText('0.066');
  await expect(liquids.getByTestId('liquids-full-volume-tube')).toContainText('0.028');

  await page.getByRole('tab', { name: 'Piping/coils' }).click();
  const grid = page.getByRole('grid', { name: 'Piping and coils' });
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(grid).toContainText('Inner pipe (tube side)');
  await expect(grid).toContainText('Outer pipe (annulus)');
  await expect(grid).toContainText('Annulus nozzles and crossover');
  // Inner pipe 12.6 × 5.441971 + 1.4515 + 2 × 2.722 + 2 × (2 × 2.722 + 0.973228) = 88.2988 kg.
  await expect(grid.getByRole('row').nth(1)).toContainText('88.3');
});

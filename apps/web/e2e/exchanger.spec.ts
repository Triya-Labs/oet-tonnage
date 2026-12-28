// M5 item 8 (ADR-0058): exchanger quick-start → the Exchanger tab with the TEMA selector, tubes, tubesheets,
// baffles, hardware and the tubesheet layout preview.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

export async function quickStartExchanger(page: Page, tag = 'E-101') {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Exchanger' }).check({ force: true });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
}

test('quick-start-exchanger-to-layout-preview', async ({ page }) => {
  await quickStartExchanger(page);
  // The Exchanger tab exists for exchangers only and the stack was seeded from the TEMA type (BEU).
  await expect(page.getByRole('tab', { name: 'Exchanger' })).toBeVisible();
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await expect(page.getByTestId('tema-designation')).toHaveText('Type BEU');
  const preview = page.getByTestId('tubesheet-preview');
  await expect(preview).toBeVisible();
  const tubes = page.getByRole('grid', { name: 'Tubes' });
  // Estimated tubes (column 9) come from the kernel layout: a number once the datasets are loaded.
  const estimated = tubes.locator('[data-cell="0:9"]');
  await expect(estimated).toHaveText(/^\d+/);
  const count = async () => Number(/^\d+/.exec((await estimated.textContent()) ?? '')?.[0]);
  const before = await count();
  expect(before).toBeGreaterThan(50);
  // A wider pitch fits fewer tubes.
  await tubes.locator('[data-cell="0:4"]').click();
  await page.keyboard.type('32');
  await page.keyboard.press('Enter');
  await expect.poll(count).toBeLessThan(before);
  await expect(page.getByText(/tubes · .* holes · tube limit/)).toBeVisible();
});

test('hardware-tick-seeds-and-count-wins', async ({ page }) => {
  await quickStartExchanger(page);
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  const hardware = page.getByRole('grid', { name: 'Bundle hardware' });
  // Tie rods: tick Fitted → seeded count 4.
  await hardware.locator('[data-cell="0:1"]').click();
  await page.keyboard.press('Space');
  await expect(hardware.locator('[data-cell="0:2"]')).toHaveText('4');
  // A datasheet tube count wins over the estimate in the preview caption.
  const tubes = page.getByRole('grid', { name: 'Tubes' });
  await tubes.locator('[data-cell="0:8"]').click();
  await page.keyboard.type('200');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Datasheet count 200/)).toBeVisible();
});

test('apply-tema-defaults-changes-stack-and-tubesheets', async ({ page }) => {
  await quickStartExchanger(page);
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await page.getByRole('combobox', { name: 'Rear head' }).selectOption('T');
  await expect(page.getByTestId('tema-designation')).toHaveText('Type BET');
  // Entered tubesheets (one stationary) now disagree with a floating-head rear: the kernel warns.
  await expect(page.getByLabel('Exchanger checks')).toContainText('stationary + floating');
  await page.getByRole('button', { name: 'Apply TEMA defaults…' }).click();
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'TEMA defaults applied' })).toBeVisible();
  const sheets = page.getByRole('grid', { name: 'Tubesheets' });
  await expect(sheets.locator('[data-cell="0:0"]')).toHaveText('Stationary');
  await expect(sheets.locator('[data-cell="1:0"]')).toHaveText('Floating');
  // The tubes lose the U flag with the U rear head gone; undo brings the whole change back in one step.
  await page.keyboard.press('Control+z');
  await expect(sheets.locator('[data-cell="0:0"]')).toHaveText('Stationary');
  await expect(sheets.locator('[data-cell="1:0"]')).toHaveCount(0);
});

test('no-axe-violations-exchanger-quick-start-and-tab', async ({ page }) => {
  const axe = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const names = (v: Awaited<ReturnType<typeof axe>>['violations']) =>
    v.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Exchanger' }).check({ force: true });
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  expect(names((await axe()).violations)).toEqual([]);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await expect(page.getByTestId('tubesheet-preview')).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Tubes' }).locator('[data-cell="0:9"]')).toHaveText(/^\d+/);
  expect(names((await axe()).violations)).toEqual([]);
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  expect(names((await axe()).violations)).toEqual([]);
});

test('quick-start-aes-seeds-the-floating-head-parts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Exchanger' }).check({ force: true });
  await dialog.getByRole('combobox', { name: 'Front head' }).selectOption('A');
  await dialog.getByRole('combobox', { name: 'Rear head' }).selectOption('S');
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await expect(page.getByTestId('tema-designation')).toHaveText('Type AES');
  const sheets = page.getByRole('grid', { name: 'Tubesheets' });
  await expect(sheets.locator('[data-cell="0:0"]')).toHaveText('Stationary');
  await expect(sheets.locator('[data-cell="1:0"]')).toHaveText('Floating');
  // Rows: tie rods, partition plates, impingement, longitudinal baffle, floating head, backing ring, joint.
  const hardware = page.getByRole('grid', { name: 'Bundle hardware' });
  await expect(hardware.locator('[data-cell="4:1"]')).toHaveText('Yes');
  await expect(hardware.locator('[data-cell="5:1"]')).toHaveText('Yes');
  await expect(hardware.locator('[data-cell="6:1"]')).toHaveText('No');
});

// M5 item 10 (ADR-0064): the kettle reboiler template → a BKU kettle stack (port shell, cone, kettle shell) and a
// shell-side operating liquid at the weir level.
test('quick-start-kettle-to-operating-liquid', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('radio', { name: 'Kettle reboiler' }).check({ force: true });
  await expect(dialog.getByRole('combobox', { name: 'Shell' })).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Kettle ID' })).toHaveValue('900');
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('E-201');
  // A kettle no wider than its port shell is refused.
  await dialog.getByRole('textbox', { name: 'Kettle ID' }).fill('600');
  await expect(dialog.getByText('The kettle ID must exceed the shell ID')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Kettle ID' }).fill('1000');
  await dialog.getByRole('textbox', { name: /Liquid level/ }).fill('700');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Service' })).toHaveValue('Kettle reboiler');

  // Elements: port shell, cone and kettle shell; the liquid sits on the shell side at 700 mm.
  const elements = page.getByRole('grid', { name: 'Elements' });
  await expect(elements.getByRole('row')).toHaveCount(7); // header + bonnet, channel, port, cone, kettle, head
  await expect(elements.getByText('Cone', { exact: true })).toBeVisible();
  const liquids = page.getByTestId('liquids-panel').getByRole('grid', { name: 'Operating liquids' });
  await expect(liquids.getByRole('row')).toHaveCount(2);
  // Columns: where, side, level mm, level %, density, volume, mass.
  await expect(liquids.locator('[data-cell="0:1"]')).toHaveText('Shell');
  await expect(liquids.locator('[data-cell="0:2"]')).toHaveText('700');
  await expect(liquids.locator('[data-cell="0:6"]')).toHaveText(/^\d/);
  // "7.44 tmodelled …": the headline number.
  const kg = async (id: string) =>
    Number(/^[\d.,]+/.exec((await page.getByTestId(`weight-${id}`).locator('dd').textContent()) ?? '')?.[0]);
  await expect(page.getByTestId('weight-operating').locator('dd')).toHaveAttribute('data-live', 'true');
  expect(await kg('operating')).toBeGreaterThan(await kg('empty'));

  // Exchanger tab: type BKU.
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await expect(page.getByTestId('tema-designation')).toHaveText('Type BKU');
});

test('live-panel-shows-bundle-weight-and-tube-side-volume', async ({ page }) => {
  await quickStartExchanger(page);
  // The kernel's bundle weight appears under the five weights (exchangers only).
  const bundle = page.getByTestId('weight-bundle');
  await expect(bundle).toBeVisible();
  await expect(bundle.locator('[data-live="true"]')).toBeVisible();
  await expect(bundle).toContainText(/[1-9]/);
  // The liquids panel (Elements tab) lists the tube-side volume next to the shell side.
  await page.getByRole('tab', { name: 'Elements' }).click();
  await expect(page.getByTestId('liquids-full-volume')).toContainText('Full shell-side volume');
  await expect(page.getByTestId('liquids-full-volume-tube')).toHaveText(/^\d/);
  // Test water: one line per side, summed in the hydrotest row; the bundle items show as displacers.
  const displacers = page.getByRole('grid', { name: 'Items displacing liquid' });
  await expect(displacers).toContainText('U-tubes');
});

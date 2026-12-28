// M3.2: the workbench store end to end — a new project autosaves to IndexedDB and reopens after a reload,
// undo/redo work from the keyboard, the vendored datasets load lazily (same origin only) and the live panel
// shows the kernel's numbers, and the tree becomes a drawer at laptop width.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function newProjectWithEquipment(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  // The editor's empty state adds to the first sub-category; it is on screen at every width. The quick-start
  // dialog opens; these tests want a blank custom equipment (quick-start.spec.ts covers the dialog).
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Blank custom equipment' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('EQ-1');
}

test('new-project-autosaves-and-reopens', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  await newProjectWithEquipment(page);
  await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
  await page.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await page.getByRole('combobox', { name: 'Design stage' }).selectOption('detailed');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  // Live panel: the kernel evaluated the equipment once the datasets loaded (a blank equipment weighs 0).
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue('Hydrocracker revamp');
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await expect(page.getByRole('combobox', { name: 'Design stage' })).toHaveValue('detailed');
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  expect(external).toEqual([]);
});

test('an-edit-just-before-a-reload-is-kept', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
  await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: /\bV-101\b/ })
    .click();
  // The sample is stored with its first edit, so without that save the whole project would be gone.
  await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]').click();
  await page.keyboard.type('16');
  const loaded = page.waitForEvent('load');
  // Inside the 300 ms the autosave waits. The page reloads itself, so the time does not depend on the test runner.
  await page.evaluate(() => {
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(enter);
    setTimeout(() => location.reload(), 150);
  });
  await loaded;
  await expect(page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]')).toHaveText('16.0');
});

test('undo-redo-from-the-keyboard', async ({ page }) => {
  await newProjectWithEquipment(page);
  await page.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await page.getByRole('combobox', { name: 'Design stage' }).selectOption('preliminary');
  // Leave the text field so Ctrl+Z is the project's undo, not the input's.
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('combobox', { name: 'Design stage' })).toHaveValue('datasheet');
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('EQ-1');
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+y');
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await expect(page.getByRole('combobox', { name: 'Design stage' })).toHaveValue('preliminary');
});

test('laptop-width-tree-drawer', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await newProjectWithEquipment(page);
  const tree = page.getByRole('navigation', { name: 'Project tree' });
  expect((await tree.boundingBox())?.width).toBe(48);
  await page.getByRole('button', { name: 'Show project tree' }).click();
  await expect(tree.getByRole('heading', { name: 'Vessels' })).toBeVisible();
  expect((await tree.boundingBox())?.width).toBeGreaterThan(200);
  await page.keyboard.press('Escape');
  await expect(tree.getByRole('heading', { name: 'Vessels' })).toBeHidden();
  // Adding from the drawer selects the new equipment and closes the drawer.
  await page.getByRole('button', { name: 'Show project tree' }).click();
  await tree.getByRole('button', { name: 'Add an equipment to Vessels' }).click();
  await expect(tree.getByRole('heading', { name: 'Vessels' })).toBeHidden();
  await page.getByRole('dialog').getByRole('button', { name: 'Blank custom equipment' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('EQ-2');
  // The five totals stay on screen in the strip and come from the kernel.
  await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
});

for (const theme of ['light', 'dark'] as const) {
  test(`no-axe-violations-with-equipment-${theme}`, async ({ page }) => {
    await newProjectWithEquipment(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}

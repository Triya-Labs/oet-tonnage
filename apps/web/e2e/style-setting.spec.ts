// M8 9a (ADR-0100): the style preference is set in Settings → Appearance, persisted in `tonnage.ui`, and applied to
// <html data-style> before first paint (no flash), also for stores saved before the style existed.
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectStyle, withStyle, STYLES } from './style-fixture';

test('Drafting sheet is the default, also for a store saved before the style existed', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('tonnage.ui'))
      localStorage.setItem(
        'tonnage.ui',
        JSON.stringify({
          state: { theme: 'light', defaultUnitSystem: 'metric', tourDone: true },
          version: 1,
        }),
      );
  });
  await page.goto('/');
  await expectStyle(page, 'drafting');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue('drafting');
});

test('choosing a style in Settings applies it at once and survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const select = page.getByRole('combobox', { name: 'Style' });
  await expect(select.locator('option')).toHaveText([
    'Drafting sheet',
    'Instrument panel',
    'Workshop ticket',
  ]);
  await select.selectOption('workshop');
  await expectStyle(page, 'workshop');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tonnage.ui') ?? 'null'));
  expect(saved.state.style).toBe('workshop');
  expect(saved.version).toBe(1);

  await page.reload();
  await expectStyle(page, 'workshop');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('combobox', { name: 'Style' })).toHaveValue('workshop');
});

for (const style of STYLES) {
  test(`first paint already carries data-style=${style}`, async ({ page }) => {
    await withStyle(page, style);
    // theme-init.js runs before the app bundle: read the attribute at DOMContentLoaded of the document, without
    // waiting for React, from a script that runs ahead of the module script.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        (window as unknown as { __styleAtDcl: string | undefined }).__styleAtDcl =
          document.documentElement.dataset['style'];
      });
    });
    await page.goto('/');
    const atDcl = await page.evaluate(() => (window as unknown as { __styleAtDcl?: string }).__styleAtDcl);
    expect(atDcl).toBe(style);
    await expectStyle(page, style);
  });
}

test('an unknown stored style falls back to Drafting sheet', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('tonnage.ui', JSON.stringify({ state: { style: 'neon' }, version: 1 })),
  );
  await page.goto('/');
  await expectStyle(page, 'drafting');
});

test('the style does not make the app request anything from another origin', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) foreign.push(r.url());
  });
  await withStyle(page, 'instrument');
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  expect(foreign).toEqual([]);
});

test('Settings with the style select has no axe violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('combobox', { name: 'Style' })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

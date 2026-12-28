// M7 item 14 (ADR-0096): every screen works in imperial units. Story "flip-a-project-to-imperial": a metric drum
// flips to imperial from the top bar and back; every tab of every equipment template, the quick-start dialogs and the
// settings screens are swept in an imperial project for a metric unit label; the flat BOM downloads in lb.
// Exceptions that stay as authored (documented in ADR-0096): the kernel's basis text (SI, so a checker can recompute),
// the part-input overrides (the part's own mm/kg), pressure, temperature and stress, and the cost pages (kg, rates are
// per kg).
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const KINDS = [
  'Vessel',
  'Exchanger',
  'Kettle reboiler',
  'Tank',
  'Stack',
  'KO drum',
  'Filter housing',
  'Storage sphere',
  'Jacketed reactor',
  'Hairpin / double pipe',
  'Silo / hopper',
  'Custom',
] as const;

// A metric unit as a word, or a tonne after a digit. `t` as a column abbreviation (`Pad t`) is not a unit.
const METRIC = /(?:^|[\s(/])(mm|kg|m²|m³|kg\/m|kg\/m²|kg\/m³)(?=[\s,.;:)\]]|$)|\d t\b/;
// Text that stays as authored (see the header).

async function metricTexts(page: Page): Promise<string[]> {
  const items: string[] = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      for (const a of ['aria-label', 'title', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v) out.push(v);
      }
      if (el instanceof HTMLInputElement && el.type !== 'file' && el.value) out.push(el.value);
      if (el instanceof HTMLOptionElement) out.push(el.textContent ?? '');
      if (el.tagName === 'text' || el.tagName === 'tspan') out.push(el.textContent ?? '');
    }
    out.push(...document.body.innerText.split('\n'));
    return out;
  });
  return [...new Set(items)].filter((s) => METRIC.test(s)).map((s) => s.slice(0, 200));
}

async function newImperialProject(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'Imperial' }).click();
  await expect(
    page.getByRole('group', { name: 'Units' }).getByRole('button', { name: 'Imperial' }),
  ).toHaveAttribute('aria-pressed', 'true');
}

async function openQuickStart(page: Page, first: boolean) {
  if (first) await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  else
    await page
      .getByRole('navigation', { name: 'Project tree' })
      .getByRole('button', { name: /^Add an equipment/ })
      .first()
      .click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('imperial-every-template-and-tab', async ({ page }) => {
  test.setTimeout(240_000);
  await newImperialProject(page);
  const found: string[] = [];
  for (const [i, kind] of KINDS.entries()) {
    const dialog = await openQuickStart(page, i === 0);
    await dialog.getByRole('radio', { name: kind, exact: true }).check({ force: true });
    await dialog.getByRole('textbox', { name: 'Tag' }).fill(`X-${i}`);
    if (kind === 'Custom') await dialog.getByRole('textbox', { name: /^Fabrication/ }).fill('1000');
    found.push(...(await metricTexts(page)).map((s) => `${kind} quick start: ${s}`));
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog).toBeHidden();
    await page
      .getByRole('button', { name: 'Dismiss' })
      .click({ timeout: 500 })
      .catch(() => undefined);
    const tabs = page.getByRole('tablist').first().getByRole('tab');
    const names = await tabs.allTextContents();
    expect(names.length).toBeGreaterThan(2);
    for (const name of names) {
      await page.getByRole('tab', { name, exact: true }).click();
      found.push(...(await metricTexts(page)).map((s) => `${kind} / ${name}: ${s}`));
    }
  }
  expect(found).toEqual([]);
});

test('imperial-settings-and-menus', async ({ page }) => {
  await newImperialProject(page);
  const dialog = await openQuickStart(page, true);
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  const found: string[] = [];
  await page.getByRole('button', { name: 'Reports' }).click();
  found.push(...(await metricTexts(page)).map((s) => `Reports menu: ${s}`));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'File' }).click();
  found.push(...(await metricTexts(page)).map((s) => `Package menu: ${s}`));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  // The choice of units names the other one.
  const inSettings = (await metricTexts(page)).filter((s) => s !== 'Metric (kg, mm)');
  found.push(...inSettings.map((s) => `Settings: ${s}`));
  await page.keyboard.press('Escape');
  expect(found).toEqual([]);
});

test('the sweep is not vacuous: a metric project trips it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  const dialog = await openQuickStart(page, true);
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  expect((await metricTexts(page)).length).toBeGreaterThan(3);
});

test('flip-a-project-to-imperial', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
  await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  const units = page.getByRole('group', { name: 'Units' });
  const grid = page.getByRole('grid', { name: 'Elements' });
  const fab = page.getByTestId('weight-fabrication').locator('dd');
  await expect(fab).toHaveAttribute('data-live', 'true');
  await expect(units.getByRole('button', { name: 'Metric' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('figcaption').getByText('TL–TL 6000 mm', { exact: false })).toBeVisible();
  const metricWeight = (await fab.textContent())!;
  expect(metricWeight).toMatch(/^[\d.,]+ ?(t|kg)(?=modelled )/);

  // Flip: lengths in inches (shell 5900 mm = 232.28 in → 232 1/4 in at 1/8 step), weights in lb or short tons.
  await units.getByRole('button', { name: 'Imperial' }).click();
  await expect(grid.locator('[data-cell="1:4"]')).toHaveText('232 1/4');
  await expect(page.locator('figcaption').getByText('TL–TL 236 1/4 in', { exact: false })).toBeVisible();
  await expect(fab).toHaveText(/^[\d.,]+ ?(lb|sh tn)/);
  expect(await metricTexts(page)).toEqual([]);

  // The unit switch is one undo step and changes nothing stored: back to metric, same numbers.
  await page.getByRole('tab', { name: 'Elements' }).focus();
  await page.keyboard.press('Control+z');
  await expect(units.getByRole('button', { name: 'Metric' })).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.locator('[data-cell="1:4"]')).toHaveText('5900');
  await expect(fab).toHaveText(metricWeight);

  // Imperial again, then the flat BOM downloads with lb headings.
  await units.getByRole('button', { name: 'Imperial' }).click();
  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'BOM as one table (CSV)', exact: true }).click(),
  ]);
  const csv = (await readFile((await dl.path())!)).toString('utf8');
  const header = csv.replace('﻿', '').split('\r\n')[0]!;
  expect(header).toContain('(lb)');
  expect(header).not.toContain('(kg)');
});

// M3 item 7: reports end to end — every report downloads from the Reports menu, from the same origin only, with no
// CSP violation, keyboard-operable, and the menu has no axe violations in either theme.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function projectWithEquipment(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  // A vessel from the quick-start dialog (M3.3) with its defaults, so reports carry real lines.
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('V-101');
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

async function download(page: Page, item: string): Promise<{ name: string; head: string }> {
  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: item, exact: true }).click(),
  ]);
  const bytes = await readFile((await dl.path())!);
  return { name: dl.suggestedFilename(), head: bytes.subarray(0, 8).toString('latin1') };
}

test('reports-download-pdf-xlsx-csv', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  const csp: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text());
  });
  await projectWithEquipment(page);

  const pdf = await download(page, 'Weight report (PDF)');
  expect(pdf.name).toMatch(/V-101-WT-.*\.pdf$/);
  expect(pdf.head.startsWith('%PDF-')).toBe(true);

  const xlsx = await download(page, 'Workbook (Excel)');
  expect(xlsx.name).toMatch(/V-101-WT-.*\.xlsx$/);
  expect(xlsx.head.startsWith('PK')).toBe(true);

  const csv = await download(page, 'BOM as one table (CSV)');
  expect(csv.name).toMatch(/BOM\.csv$/);
  expect(csv.head.startsWith('ï»¿')).toBe(true); // UTF-8 BOM

  for (const item of [
    'Project summary (PDF)',
    'Project workbook (Excel)',
    'Material take-off (PDF)',
    'Material take-off (Excel)',
  ]) {
    const f = await download(page, item);
    expect(f.head.startsWith(f.name.endsWith('.pdf') ? '%PDF-' : 'PK')).toBe(true);
  }
  expect(external).toEqual([]);
  expect(csp).toEqual([]);
});

test('reports-menu-keyboard', async ({ page }) => {
  await projectWithEquipment(page);
  const trigger = page.getByRole('button', { name: 'Reports' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Weight report (PDF)' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Workbook (Excel)', exact: true })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Material take-off (Excel)' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Weight report (PDF)' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  test(`reports-menu-no-axe-violations-${theme}`, async ({ page }) => {
    await projectWithEquipment(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.getByRole('button', { name: 'Reports' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('[role="menu"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}

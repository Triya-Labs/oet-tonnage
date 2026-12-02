// M7 item 12, the diff acceptance check (PRD §18 scenario, ROADMAP M7): an EPC sends a project package of two
// equipment; the vendor opens it on another machine, adds 2.3 t of internals to V-101 and returns an equipment
// package; the EPC compares the return against its rev 0 and the diff view shows +2.3 t on V-101, with V-102 left
// out because the return does not carry it. Weights are the kernel's; the 2300 kg is the only seeded number.
// The setup is in diff-fixture.ts (shared with the screenshots).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { epcAndVendor } from './diff-fixture';

test('epc-vendor-return-shows-2-3-t', async ({ page, browser, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  const watch = (p: Page) =>
    p.on('request', (r) => {
      const url = new URL(r.url());
      if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
    });
  watch(page);
  const { epc, returned } = await epcAndVendor(page, browser, watch);

  // EPC: compare the return with rev 0.
  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compare packages…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare packages' });
  await dialog.getByRole('group', { name: 'To' }).getByLabel('Source').selectOption('file');
  await dialog.getByRole('group', { name: 'From' }).getByLabel('Package file').setInputFiles(epc);
  await dialog.getByRole('group', { name: 'To' }).getByLabel('Package file').setInputFiles(returned);
  await dialog.getByRole('button', { name: 'Compare' }).click();
  const result = dialog.getByTestId('compare-result');
  await expect(
    result.getByText(/^To: Vendor B return · equipment package, 1 equipment, from B\. Vendor/),
  ).toBeVisible();

  // V-102 is only in the EPC package: out of scope, and said so.
  await expect(
    result.getByText(/^1 equipment of the larger package are not in the equipment package/),
  ).toBeVisible();
  await expect(result.getByRole('status')).toContainText(
    '0 added · 0 removed · 1 changed · 0 unchanged equipment.',
  );
  const equipment = result.getByRole('grid', { name: /^Equipment, / });
  await expect(equipment.getByRole('row')).toHaveCount(2);
  await expect(equipment).toContainText('V-101');
  await expect(equipment).toContainText('Changed');
  await expect(equipment).not.toContainText('V-102');

  // The totals: +2.30 t modelled in the empty bucket (and in operating); fabrication is untouched.
  const totals = result.getByRole('grid', { name: /^Weights of the compared equipment/ });
  const WEIGHT_ROW = { fabrication: 0, empty: 1, operating: 2 };
  const change = (row: number) => totals.locator(`[data-cell="${row}:3"]`);
  const modelled = (row: number) => totals.locator(`[data-cell="${row}:4"]`);
  await expect(modelled(WEIGHT_ROW.empty)).toContainText('+2.30 t');
  // The change column adds the allowance of the maturity matrix, so it is a little more; its basis says how much.
  await expect(change(WEIGHT_ROW.empty)).toContainText(/^\+2\.[3-9]\d t/);
  await expect(change(WEIGHT_ROW.empty)).toContainText('+2.30 t modelled');
  await expect(modelled(WEIGHT_ROW.operating)).toContainText('+2.30 t');
  await expect(modelled(WEIGHT_ROW.fabrication)).toContainText(/^0\.00 t/);

  // The line that carries it, highlighted as added.
  const lines = result.getByRole('grid', { name: /^Line changes/ });
  await expect(lines.getByRole('row')).toHaveCount(2);
  await expect(lines).toContainText('Vendor internals');
  await expect(lines).toContainText('Added');
  await expect(lines).toContainText('+2300 kg');
  await expect(lines.locator('tbody tr').first()).toHaveAttribute('data-tone', 'added');
  // No rate card on either side: no cost grid.
  await expect(result.getByRole('grid', { name: /^Cost/ })).toHaveCount(0);

  const axe = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations).toEqual([]);

  // Comparing every equipment lists V-102 as removed from the return.
  await dialog.getByLabel('Compare every equipment').check();
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(result.getByRole('status')).toContainText('0 added · 1 removed · 1 changed');
  await expect(result.getByRole('grid', { name: /^Equipment, / })).toContainText('V-102');
  expect(external).toEqual([]);
});

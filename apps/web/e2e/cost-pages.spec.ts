// M7 item 9 (ADR-0092), an M7 acceptance check: the cost page appears only with a rate card. The card is entered in
// the Settings tab (item 8) with synthetic rates in a made-up currency; the PDF and XLSX reports gain a cost page,
// "Strip cost data" leaves it out, the package export strips the card, and the compare dialog shows the cost delta.
import AxeBuilder from '@axe-core/playwright';
import { readPackage, readZip } from '@oet/tonnage-core';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function newProject(page: Page, name: string, tag: string) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill(tag);
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

/** A synthetic card through the editor: material, fabrication (the quick-start vessel is vertical) and extras. */
async function addRateCard(page: Page) {
  await page.getByRole('tab', { name: 'Settings' }).click();
  const section = page.getByTestId('rate-card');
  await section.getByRole('textbox', { name: 'Currency label' }).fill('XC');
  await section.getByRole('button', { name: 'Create empty rate card' }).click();
  const csv = section.getByRole('form', { name: 'Paste CSV' });
  const rows: [string, string][] = [
    ['material', 'family,form,rate\nCarbon steel,plate,2\nCarbon steel,pipe,2.5\nCarbon steel,forging,4'],
    ['fabrication', 'class,family,rate\nvessel-vertical,Carbon steel,3'],
    ['extras', 'label,kind,value,scope\nPainting,percent,10,equipment\nTransport,lump,5000,project'],
  ];
  for (const [block, text] of rows) {
    await csv.getByLabel('Block').selectOption(block);
    await csv.getByRole('textbox', { name: 'CSV rows' }).fill(text);
    await csv.getByRole('button', { name: 'Add rows' }).click();
    await expect(csv).toContainText('Imported');
  }
  await page.getByRole('tab', { name: 'Elements' }).click();
}

async function download(page: Page, item: string, stripCost = false) {
  await page.getByRole('button', { name: 'Reports' }).click();
  const strip = page.getByRole('menuitemcheckbox', { name: 'Strip cost data' });
  if ((await strip.count()) > 0 && (await strip.getAttribute('aria-checked')) !== String(stripCost))
    await strip.click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: item, exact: true }).click(),
  ]);
  await expect(page.getByRole('menu')).toBeHidden();
  return new Uint8Array(await readFile((await dl.path())!));
}

function sheetNames(bytes: Uint8Array): string[] {
  const z = readZip(bytes);
  if (!z.ok) throw new Error('not a zip');
  return [...new TextDecoder().decode(z.files['xl/workbook.xml']).matchAll(/<sheet name="([^"]+)"/g)].map(
    (m) => m[1]!,
  );
}
const pdfPages = (b: Uint8Array): number =>
  (
    Buffer.from(b)
      .toString('latin1')
      .match(/\/Type \/Page\b/g) ?? []
  ).length;

test('cost-page-only-with-a-rate-card', async ({ page }) => {
  await newProject(page, 'Hydrocracker revamp', 'V-101');

  // No rate card: no cost sheet, no cost page, no strip option.
  const xlsx0 = await download(page, 'Workbook (XLSX)');
  expect(sheetNames(xlsx0)).not.toContain('Cost (estimate)');
  const roll0 = await download(page, 'Roll-up workbook (XLSX)');
  expect(sheetNames(roll0)).not.toContain('Cost (estimate)');
  const pdf0 = await download(page, 'Weight report (PDF)');
  const summary0 = await download(page, 'Project summary (PDF)');
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Strip cost data' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // With a rate card: a Cost (estimate) sheet and page in every cost-bearing report.
  await addRateCard(page);
  const xlsx1 = await download(page, 'Workbook (XLSX)');
  expect(sheetNames(xlsx1)).toContain('Cost (estimate)');
  const roll1 = await download(page, 'Roll-up workbook (XLSX)');
  expect(sheetNames(roll1).slice(0, 2)).toEqual(['Summary', 'Cost (estimate)']);
  expect(pdfPages(await download(page, 'Weight report (PDF)'))).toBeGreaterThan(pdfPages(pdf0));
  expect(pdfPages(await download(page, 'Project summary (PDF)'))).toBeGreaterThan(pdfPages(summary0));
  // The material take-off and the flat BOM carry no cost.
  expect(sheetNames(await download(page, 'Material take-off (XLSX)'))).toEqual([
    'MTO by family',
    'MTO by spec',
  ]);

  // Strip cost data: back to the no-card reports.
  expect(sheetNames(await download(page, 'Workbook (XLSX)', true))).toEqual(sheetNames(xlsx0));
  expect(pdfPages(await download(page, 'Weight report (PDF)', true))).toBe(pdfPages(pdf0));
  expect(sheetNames(await download(page, 'Roll-up workbook (XLSX)', true))).toEqual(sheetNames(roll0));

  // Removing the card removes the cost pages again, and the strip option with it.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByTestId('rate-card').getByRole('button', { name: 'Remove rate card' }).click();
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Strip cost data' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(sheetNames(await download(page, 'Workbook (XLSX)'))).not.toContain('Cost (estimate)');
});

test('strip-cost-data-on-package-export', async ({ page }) => {
  await newProject(page, 'Hydrocracker revamp', 'V-101');
  const open = async () => {
    await page.getByRole('button', { name: 'Package', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Export package…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export package' });
    await dialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
    return dialog;
  };
  const exportBytes = async (strip: boolean | undefined) => {
    const dialog = await open();
    const box = dialog.getByRole('checkbox', { name: 'Strip cost data' });
    if (strip === undefined) {
      // Nothing to strip without a rate card: the box is off and says why.
      await expect(box).toBeDisabled();
      await expect(dialog).toContainText('no rate card');
    } else if (strip) await box.check();
    else await expect(box).not.toBeChecked();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Export' }).click(),
    ]);
    await expect(dialog).toBeHidden();
    const read = readPackage(new Uint8Array(await readFile((await dl.path())!)));
    if (!read.ok) throw new Error('unreadable package');
    return read.package.project.settings.rateCard;
  };

  expect(await exportBytes(undefined)).toBeUndefined();
  await addRateCard(page);
  expect((await exportBytes(false))?.currency).toBe('XC');
  expect(await exportBytes(true)).toBeUndefined();
});

test('compare-cost-delta-with-rate-cards-on-both-sides', async ({ page }) => {
  await newProject(page, 'Hydrocracker revamp', 'V-101');
  await addRateCard(page);
  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export package…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export package' });
  await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Export' }).click(),
  ]);
  const rev0 = {
    name: dl.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile((await dl.path())!),
  };

  // Two off: the cost of the compared equipment doubles, priced with each side's own card.
  await page.getByRole('textbox', { name: 'Qty' }).fill('2');
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compare packages…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare packages' });
  await dialog.getByRole('group', { name: 'From' }).getByLabel('Package file').setInputFiles(rev0);
  await dialog.getByRole('button', { name: 'Compare' }).click();
  const result = dialog.getByTestId('compare-result');
  const cost = result.getByRole('grid', { name: /^Cost of the compared equipment/ });
  await expect(cost).toBeVisible();
  await expect(cost).toContainText('XC');
  await expect(cost).toContainText('+XC');
  await expect(result).toContainText('estimates from each side');

  // The same file against a project without a card gives no cost grid, only the reason.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByTestId('rate-card').getByRole('button', { name: 'Remove rate card' }).click();
  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Compare packages…' }).click();
  await dialog.getByRole('group', { name: 'From' }).getByLabel('Package file').setInputFiles(rev0);
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(result.getByRole('grid', { name: /^Cost of the compared equipment/ })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`reports-menu-with-strip-cost-no-axe-violations-${theme}`, async ({ page }) => {
    await newProject(page, 'Hydrocracker revamp', 'V-101');
    await addRateCard(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await page.getByRole('button', { name: 'Reports' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Strip cost data' })).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[role="menu"]').analyze();
    expect(results.violations).toEqual([]);
    // Keyboard: the checkbox is reachable with End and toggles with Space.
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitemcheckbox', { name: 'Strip cost data' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('menuitemcheckbox', { name: 'Strip cost data' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
}

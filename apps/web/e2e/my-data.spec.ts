// My parts in the data book and My data in Settings (M9 step 7, ADR-0144): a part goes to all projects and to a colleague
// as a file; the files of release 1.0 open with the same weights; a company standard is ticked per project.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { create, newProject, openQuickStart } from './elements-builds';

const V1 = '../../reference-cases/fixtures/v1.0';
const WEIGHTS = JSON.parse(
  readFileSync(new URL('../../../reference-cases/fixtures/v1.0/weights.json', import.meta.url), 'utf8'),
) as { equipment: Record<string, { weights: { fabrication: { total: number } } }> };

const book = (page: Page) => page.getByTestId('data-book');
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const openSettings = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true }).click();
const tonnes = async (page: Page) => {
  const dd = page.getByTestId('weight-fabrication').locator('dd');
  await expect(dd).toHaveAttribute('data-live', 'true');
  return parseFloat((await dd.textContent())!);
};

async function vesselWithLug(page: Page) {
  await newProject(page, 'Lugs');
  await create(page, await openQuickStart(page, null, 'V-101'));
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page.getByRole('button', { name: 'Build your own part' }).click();
  const sheet = page.getByTestId('custom-part');
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill('Our lug');
  await sheet
    .getByRole('navigation', { name: 'Add a piece' })
    .getByRole('button', { name: 'Plate', exact: true })
    .click();
  await page.getByRole('button', { name: 'Done' }).click();
}

test('a-part-for-all-projects-and-for-a-colleague', async ({ page, browser }) => {
  await vesselWithLug(page);
  await page.getByTestId('data-book-open').click();
  await book(page).getByRole('button', { name: 'My parts' }).click();
  const parts = book(page).getByTestId('my-parts');
  await expect(parts.getByRole('row', { name: /Our lug/ })).toContainText('V-101');
  await parts.getByRole('button', { name: 'Use in all my projects: Our lug' }).click();
  await expect(parts.getByRole('status')).toContainText('Our lug');
  // A part that is in use stays.
  await parts.getByRole('button', { name: 'Delete Our lug' }).click();
  await parts.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(parts.getByRole('status')).toContainText('still used in V-101');
  await parts.getByRole('button', { name: 'Open Our lug' }).click();
  await expect(
    page.getByTestId('custom-part').getByRole('textbox', { name: 'Name of the part' }),
  ).toHaveValue('Our lug');
  await page.getByRole('button', { name: 'Done' }).click();

  await openSettings(page);
  await expect(settings(page).getByTestId('my-data-amount')).toHaveText('1 part');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    settings(page).getByRole('button', { name: 'Save my data to a file' }).click(),
  ]);

  const other = await browser.newContext();
  const colleague = await other.newPage();
  await colleague.goto('/');
  await openSettings(colleague);
  await colleague.getByTestId('my-data-input').setInputFiles((await file.path())!);
  await expect(colleague.getByTestId('my-data-notice')).toContainText('1 new');
  await settings(colleague).getByRole('button', { name: 'Open the data book' }).click();
  await book(colleague).getByRole('button', { name: 'My parts' }).click();
  await expect(book(colleague).getByRole('row', { name: /Our lug/ })).toBeVisible();
  await other.close();
});

test('files-of-release-1-0-open-with-the-same-weights', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.getByTestId('my-data-input').setInputFiles(`${V1}/my-library.json`);
  await expect(page.getByTestId('my-data-notice')).toHaveText(
    'The file is read: 3 new, 0 changed, 0 you already had.',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(`${V1}/project.tonnage.zip`);
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  for (const [tag, { weights }] of Object.entries(WEIGHTS.equipment)) {
    if (!(await page.getByRole('textbox', { name: 'Tag' }).isVisible()))
      await page
        .getByTestId('equipment-list')
        .getByRole('button', { name: `Open ${tag}` })
        .click();
    else if ((await page.getByRole('textbox', { name: 'Tag' }).inputValue()) !== tag)
      await page
        .getByRole('navigation', { name: 'Project tree' })
        .getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })
        .click();
    await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue(tag);
    await expect.poll(() => tonnes(page)).toBeCloseTo(weights.fabrication.total / 1000, 1);
  }

  // The project follows a company standard; without it the packing support of R-101 is (653.8 − 304.1) × 1.1 heavier.
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: /\bR-101\b/ })
    .click();
  const rowInUse = async (text: RegExp) => {
    await page.getByRole('tab', { name: 'Internals' }).click();
    await page
      .getByRole('combobox', { name: 'Open my parts…' })
      .selectOption({ label: 'Packing support ring and beams' });
    await expect(page.getByTestId('table-row-used')).toHaveText(text);
    await page.getByRole('button', { name: 'Done' }).click();
  };
  await rowInUse(/come from your company standard, not from this table/);
  await openSettings(page);
  const use = settings(page).getByRole('checkbox', { name: 'Use in this project: ACME standard' });
  await expect(use).toBeChecked();
  await use.uncheck();
  await page.keyboard.press('Escape');
  await expect.poll(() => tonnes(page)).toBeCloseTo(41.02, 1);
  await rowInUse(/is 4000 mm here, so the last row is used/);
  await openSettings(page);
  await use.check();
  await page.keyboard.press('Escape');
  await expect.poll(() => tonnes(page)).toBeCloseTo(40.64, 1);
});

for (const theme of ['light', 'dark'] as const)
  test(`my-parts-and-my-data-are-accessible-${theme}`, async ({ page }) => {
    await vesselWithLug(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const axe = async (selector: string) =>
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
          .include(selector)
          .analyze()
      ).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    await page.getByTestId('data-book-open').click();
    await book(page).getByRole('button', { name: 'My parts' }).click();
    await book(page).getByRole('button', { name: 'Use in all my projects: Our lug' }).click();
    await book(page).getByRole('button', { name: 'Delete Our lug' }).click();
    expect(await axe('[data-testid="data-book"]')).toEqual([]);
    await page.keyboard.press('Escape');
    await openSettings(page);
    await page.getByTestId('my-data-input').setInputFiles(`${V1}/company-standard.json`);
    await expect(settings(page).getByTestId('standards')).toContainText('ACME standard');
    expect(await axe('dialog[open]')).toEqual([]);
  });

// `pnpm screenshots` for the add-element audit: the Add row flow and one multi-element, mixed-support build per
// equipment type, 1920×1080 light, written to screenshots/elements-*.png (built by elements-builds.ts).
import { test, type Page } from '@playwright/test';
import {
  addRowBelow,
  buildColumn,
  buildDrum,
  buildExchanger,
  buildKettle,
  buildReactor,
  buildSupported,
  buildTank,
  create,
  newProject,
  openQuickStart,
} from './elements-builds';

const SIZE = { width: 1920, height: 1080 };

async function shot(page: Page, name: string) {
  await page.getByTestId('weight-fabrication').locator('dd[data-live="true"]').waitFor();
  const dismiss = page.getByRole('button', { name: 'Dismiss' });
  if (await dismiss.count()) await dismiss.first().click();
  await page.mouse.move(0, SIZE.height - 1);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `screenshots/elements-${name}-1920x1080-light.png` });
}

test('elements audit 1920x1080 light', async ({ page }) => {
  await page.setViewportSize(SIZE);
  await newProject(page, 'Plant combinations');

  // 1. The add flow on a plain quick-started column: four rows, then Add row (Ctrl+Enter) puts a new shell below.
  const d = await openQuickStart(page, null, 'C-100');
  await d.getByRole('textbox', { name: /Inside diameter/ }).fill('3000');
  await d.getByRole('textbox', { name: /Length TL–TL/ }).fill('12000');
  await create(page, d);
  await shot(page, 'vessel-before-add');
  const grid = page.getByRole('grid', { name: 'Elements' });
  await addRowBelow(grid, page, 2);
  await shot(page, 'vessel-add-row');
  await page.getByRole('combobox', { name: 'Add element' }).focus();
  await shot(page, 'vessel-add-element-picker');
  await page
    .getByRole('button', { name: 'Delete equipment' })
    .click()
    .catch(() => undefined);

  // 2. Column: cylinder + cone + cylinder, torispherical bottom, hemispherical top, skirt.
  await buildColumn(page);
  await shot(page, 'vessel-column-combined');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await shot(page, 'vessel-column-supports');

  // 3. Horizontal drum: different heads, two courses, saddles (changed to lugs on the Supports tab afterwards).
  await buildDrum(page);
  await shot(page, 'vessel-drum-combined');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await shot(page, 'vessel-drum-saddles');

  // 4. Legs and lugs vessels.
  await buildSupported(page, 'V-201', 'Legs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await shot(page, 'vessel-legs');
  await buildSupported(page, 'V-202', 'Support lugs');
  await page.getByRole('tab', { name: 'Supports' }).click();
  await shot(page, 'vessel-lugs');

  // 5. Exchangers.
  await buildExchanger(page);
  await shot(page, 'exchanger-elements');
  await page.getByRole('tab', { name: 'Exchanger' }).click();
  await shot(page, 'exchanger-tab');
  await buildKettle(page);
  await shot(page, 'kettle-elements');

  // 6. Tank: sixth course and a dome roof.
  await buildTank(page);
  await page.getByRole('grid', { name: 'Courses' }).scrollIntoViewIfNeeded();
  await shot(page, 'tank-courses-roof');

  // 7. Reactor: a limpet jacket added beside the conventional one.
  await buildReactor(page);
  await page.getByRole('grid', { name: 'Jackets' }).scrollIntoViewIfNeeded();
  await shot(page, 'reactor-jackets');
});

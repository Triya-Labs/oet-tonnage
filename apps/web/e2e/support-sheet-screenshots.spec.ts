// `pnpm screenshots` for M9 step 2 (ADR-0122): the support screen for each kind, light and dark at both sizes.
import { expect, test } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

test.use({ deviceScaleFactor: 2 });

const KINDS = [
  { file: 'saddles', tag: 'D-101', id: '3200', length: '20000' },
  {
    file: 'skirt',
    tag: 'C-101',
    support: 'Skirt with base ring and anchor chairs',
    id: '2400',
    length: '20000',
  },
  {
    file: 'brackets',
    tag: 'V-101',
    support: 'Support lugs',
    id: '1800',
    length: '5000',
    press: 'Continuous top and bottom rings',
  },
  { file: 'legs', tag: 'V-102', support: 'Legs', id: '1800', length: '5000', press: 'I-beam' },
];

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    for (const k of KINDS)
      test(`support-sheet ${k.file} ${width} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await newProject(page, 'Supports');
        if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
        const dialog = await openQuickStart(page, null, k.tag);
        if (!k.support) await dialog.getByRole('radio', { name: 'Horizontal' }).check();
        await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill(k.id);
        await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill(k.length);
        if (k.support)
          await dialog.getByRole('combobox', { name: 'Support' }).selectOption({ label: k.support });
        await create(page, dialog);
        await page.getByRole('tab', { name: 'Supports' }).click();
        const sheet = page.getByTestId('support-sheet');
        if (k.press) await sheet.getByRole('button', { name: k.press }).click();
        else {
          const base = sheet.getByRole('textbox', { name: /^Base (plate|ring) thickness/ });
          await base.fill('40');
          await base.press('Enter');
        }
        await expect(page.getByTestId('support-sheet-weight')).toHaveText(/\d/);
        await page.getByRole('button', { name: 'Dismiss' }).click();
        await page.mouse.move(0, height - 1);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(2200); // the change highlight has faded
        await page.screenshot({ path: `screenshots/m9-2-${k.file}-${width}x${height}-${theme}.png` });
      });

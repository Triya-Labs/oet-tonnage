// `pnpm screenshots` for M9 item 7 (ADR-0147): the widest tables of the sample project with the columns in use, and one
// with all of them.
import { expect, test } from '@playwright/test';

const VIEWS = [
  ['drum-nozzles', 'V-101', 'Nozzles'],
  ['column-internals', 'C-101', 'Internals'],
  ['hairpin-piping', 'E-401', 'Piping/coils'],
] as const;

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`fewer columns ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      const dismiss = page.getByRole('button', { name: 'Dismiss' });
      if (await dismiss.isVisible()) await dismiss.click();
      const shot = (name: string) =>
        page.screenshot({ path: `screenshots/m9-7-columns-${name}-${width}x${height}-${theme}.png` });
      for (const [name, tag, tab] of VIEWS) {
        const drawer = width <= 1366;
        if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
        await page
          .getByRole('navigation', { name: 'Project tree' })
          .getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })
          .click();
        if (drawer) await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await shot(name);
      }
      await page.getByRole('button', { name: /^More columns/ }).click();
      await shot('all');
    });

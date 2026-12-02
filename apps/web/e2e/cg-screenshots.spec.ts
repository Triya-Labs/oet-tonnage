// `pnpm screenshots` for issue #182 (ADR-0111): the kernel CG on the sketch and the live panel's CG line, for a
// horizontal drum (V-101), a column (C-101) and a tank (T-301) of the sample project. Writes to screenshots/m8/cg/.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const tag of ['V-101', 'C-101', 'T-301'] as const)
  for (const size of SIZES)
    for (const theme of ['light', 'dark'] as const)
      test(`cg ${tag} ${size.width}x${size.height} ${theme}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.goto('/');
        await page
          .getByRole('main')
          .getByRole('button', { name: 'Open sample project', exact: true })
          .click();
        await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
        const dismiss = page.getByRole('button', { name: 'Dismiss' });
        if (await dismiss.isVisible()) await dismiss.click();
        if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const drawer = size.width <= 1366;
        if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
        await page
          .getByRole('navigation', { name: 'Project tree' })
          .getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })
          .click();
        if (drawer) await page.keyboard.press('Escape');
        if (drawer) {
          await page.locator('button[aria-controls="live-panel"]').click();
          await expect(page.locator('#live-panel')).toBeInViewport({ ratio: 1 });
          await page.waitForTimeout(400);
        }
        await expect(page.getByTestId('live-cg')).toBeVisible();
        await expect(page.getByTestId('sketch-cg').first()).toBeVisible();
        const ready = page.getByRole('button', { name: 'Dismiss' });
        if (await ready.isVisible()) await ready.click();
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `screenshots/m8/cg/${tag}-${size.width}x${size.height}-${theme}.png` });
      });

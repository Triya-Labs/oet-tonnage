// `pnpm screenshots` for M8 item S (ADR-0105): the full sample project, one equipment of each type, with the
// per-tab note. Written to screenshots/m8/sample/.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

const VIEWS = [
  { name: 'drum-elements', tag: 'V-101', tab: 'Elements' },
  { name: 'kettle-exchanger', tag: 'E-301', tab: 'Exchanger' },
  { name: 'hairpin-piping', tag: 'E-401', tab: 'Piping/coils' },
  { name: 'tank', tag: 'T-301', tab: 'Tank' },
  { name: 'sphere-elements', tag: 'TK-501', tab: 'Elements' },
  { name: 'custom-lump', tag: 'AC-101', tab: 'Lump weights' },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`sample project ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
      const dismiss = page.getByRole('button', { name: 'Dismiss' });
      if (await dismiss.isVisible()) await dismiss.click();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const tree = page.getByRole('navigation', { name: 'Project tree' });
      for (const view of VIEWS) {
        // At ≤1366 px the tree is a drawer behind the top-bar toggle.
        const drawer = size.width <= 1366;
        if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
        await tree.getByRole('button', { name: new RegExp(`\\b${view.tag}\\b`) }).click();
        if (drawer) await page.keyboard.press('Escape');
        await page.getByRole('tab', { name: view.tab, exact: true }).click();
        await expect(page.getByTestId('sample-note')).toBeVisible();
        await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
        await page.mouse.move(size.width - 1, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `screenshots/m8/sample/sample-${view.name}-${size.width}x${size.height}-${theme}.png`,
        });
      }
    });
  }
}

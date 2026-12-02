// `pnpm screenshots` for M8 R6 (docs/UI-DESIGN.md §3): the motion layer frozen mid-flight. The sketch draw-in is
// paused 200 ms into its 420 ms run; the edit frame shows the delta chip and the accent wash on the changed weight
// rows and table cells at the start of their 900 ms fade. Writes to screenshots/m8/r6/ (the M8 gallery path is
// owned by item Q).
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`m8-r6 motion ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
      const dismiss = page.getByRole('button', { name: 'Dismiss' });
      if (await dismiss.isVisible()) await dismiss.click();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const drawer = size.width <= 1366;
      const tree = page.getByRole('navigation', { name: 'Project tree' });
      const pick = async (tag: string) => {
        if (drawer) await page.locator('button[aria-controls="project-tree"]').click();
        await tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) }).click();
        if (drawer) await page.keyboard.press('Escape');
      };
      const openPanel = async () => {
        if (!drawer) return;
        await page.locator('button[aria-controls="live-panel"]').click();
        await expect(page.locator('#live-panel')).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(400);
      };

      await pick('V-101');
      await openPanel();
      await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);

      // Edit: a thicker shell. Freeze the wash at its start and keep the chip on screen.
      const grid = page.getByRole('grid', { name: 'Elements' });
      if (drawer) await page.keyboard.press('Escape');
      await grid.locator('[data-cell="1:3"]').click();
      await page.keyboard.type('20');
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-delta]')).toHaveText(/^\+/);
      await page.evaluate(() => {
        for (const a of document.getAnimations()) {
          const name = (a as CSSAnimation).animationName;
          if (name === 'wash-a' || name === 'wash-b') {
            a.pause();
            a.currentTime = 100;
          } else a.pause();
        }
      });
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `screenshots/m8/r6/edit-delta-${size.width}x${size.height}-${theme}.png`,
      });
      await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));

      // Switch equipment: freeze the sketch draw-in part-way.
      await pick('C-101');
      await openPanel();
      await page.waitForSelector('[data-draw]');
      await page.evaluate(() => {
        for (const a of document.getAnimations()) {
          a.pause();
          if ((a as CSSAnimation).animationName?.startsWith('sk-')) a.currentTime = 200 + 18 * 0; // 200 ms in
        }
      });
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `screenshots/m8/r6/sketch-draw-in-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}

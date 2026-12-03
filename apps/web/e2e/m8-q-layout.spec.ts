// M8 Q: layout checks the visual QA found by eye. In every style, on the sample project at 1920×1080:
// no table head is cut with an ellipsis, the ten tabs of an exchanger fit their row, the title block stays one row
// high and the one-row hydrotest table shows its whole row.
import { expect, test } from '@playwright/test';
import { STYLES, expectStyle, withStyle } from './style-fixture';

for (const style of STYLES) {
  test(`m8-q layout ${style}`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await withStyle(page, style, 'light');
    await page.goto('/');
    await expectStyle(page, style);
    await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
    await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
    const tree = page.getByRole('navigation', { name: 'Project tree' });

    const cut: string[] = [];
    for (const tag of ['V-101', 'R-301', 'E-201', 'T-301']) {
      await tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) }).click();
      const tabs = page.getByRole('tab');
      for (let i = 0; i < (await tabs.count()); i++) {
        await tabs.nth(i).click();
        const found = await page.evaluate(() =>
          [...document.querySelectorAll('[data-schedule] thead *')]
            .filter(
              (e) =>
                e.scrollWidth > e.clientWidth + 1 &&
                !e.classList.contains('visually-hidden') &&
                e.textContent,
            )
            .map((e) => e.textContent ?? ''),
        );
        cut.push(...found.map((h) => `${tag} tab ${i + 1}: ${h}`));
      }
      const metrics = await page.evaluate(() => {
        const list = document.querySelector('[role=tablist]')!;
        const block = document.querySelector('[data-ui=title-block]')!;
        return {
          tabsOverflow: list.scrollWidth - list.clientWidth,
          blockHeight: block.getBoundingClientRect().height,
        };
      });
      expect(metrics.tabsOverflow, `${tag}: all tabs fit`).toBeLessThanOrEqual(0);
      expect(metrics.blockHeight, `${tag}: title block is one row`).toBeLessThan(70);
    }
    expect(cut, 'table heads cut with an ellipsis').toEqual([]);

    // The hydrotest table (one row) shows its whole row: its scroll box has nothing left to scroll.
    await tree.getByRole('button', { name: /\bV-101\b/ }).click();
    await page.getByRole('tab', { name: 'Elements', exact: true }).click();
    const hidden = await page.getByRole('grid', { name: 'Hydrotest' }).evaluate((grid) => {
      const box = grid.closest('[data-schedule]')?.querySelector('[class*="scroller"]') ?? grid;
      return box.scrollHeight - box.clientHeight;
    });
    expect(hidden, 'hydrotest row is clipped').toBeLessThanOrEqual(1);
  });
}

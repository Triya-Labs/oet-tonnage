// A client's nozzle schedule goes in by paste (M9 step 6, ADR-0141): 30 nozzles, every size right, projections from the
// centreline turned into necks from the shell.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { THIRTY_NOZZLES, THIRTY_READ } from '../src/builders/thirty';
import { drumWithNozzleTab, pasteSchedule } from './nozzle-paste-steps';

test.use({ actionTimeout: 10_000, viewport: { width: 1366, height: 768 } });

test('thirty-nozzles-by-paste-with-every-size-right', async ({ page }) => {
  const grid = await drumWithNozzleTab(page);
  const dialog = await pasteSchedule(page, THIRTY_NOZZLES);
  await expect(dialog.getByRole('radio', { name: /centreline of the vessel/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Paste rows' }).click();
  await expect(grid.locator('tbody tr')).toHaveCount(30);
  const heads = await grid.locator('thead th[aria-colindex]').evaluateAll((ths) =>
    ths.map((th) => ({
      name: (th.textContent ?? '').trim().toLowerCase(),
      at: Number(th.getAttribute('aria-colindex')) - 1,
    })),
  );
  const col = (name: string) => heads.find((h) => h.name.startsWith(name))?.at;
  const at = (row: number, name: string) => grid.locator(`[data-cell="${row}:${col(name)}"]`);
  for (const [i, [mark, qty, nps, cls, type, facing, projection]] of THIRTY_READ.entries()) {
    await expect(at(i, 'mark')).toHaveText(mark);
    await expect(at(i, 'qty')).toHaveText(String(qty));
    await expect(at(i, 'nps')).toHaveText(String(nps));
    await expect(at(i, 'class')).toHaveText(String(cls));
    await expect(at(i, 'flange')).toHaveText(type);
    await expect(at(i, 'facing')).toHaveText(facing);
    await expect(at(i, 'projection')).toHaveText(projection === undefined ? '—' : String(projection));
    // Every nozzle is weighed.
    await expect(at(i, 'weight')).toHaveText(/[1-9]/);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`nozzle-paste-axe-${theme}`, async ({ page }) => {
    await drumWithNozzleTab(page);
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    const check = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
        [],
      );
    };
    await check();
    const dialog = await pasteSchedule(page, THIRTY_NOZZLES);
    await check();
    await dialog.getByRole('button', { name: 'Paste rows' }).click();
    await check();
  });
}

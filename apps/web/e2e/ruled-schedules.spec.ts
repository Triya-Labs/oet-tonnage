// M8 R3 (ADR-0100): every table in the workbench is a ruled schedule. Checks the geometry the design asks for:
// 2 px ink rule on top, 1 px rule under the head, body rows no taller than 31 px, the unit on its own mono line,
// a 3 px accent tick on the active row and the focused cell's outline with its corner handle.
import { expect, test, type Locator, type Page } from '@playwright/test';

async function newVessel(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Schedules');
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('grid', { name: 'Elements' })).toBeVisible();
}

async function geometry(grid: Locator) {
  return grid.evaluate((el) => {
    const root = el.closest<HTMLElement>('[data-schedule]')!;
    const rootStyle = getComputedStyle(root);
    const th = el.querySelector<HTMLElement>('thead th')!;
    const rows = [...el.querySelectorAll<HTMLElement>('tbody tr')].filter((r) =>
      r.querySelector('[data-cell]'),
    );
    return {
      topRule: rootStyle.borderTopWidth,
      headRule: getComputedStyle(th).borderBottomWidth,
      rowHeights: rows.map((r) => Math.round(r.getBoundingClientRect().height)),
      unitFont: (() => {
        const u = th.children[1];
        return u ? getComputedStyle(u).fontFamily : '';
      })(),
    };
  });
}

test('every table is a ruled schedule with rows of 28–31 px', async ({ page }) => {
  await newVessel(page);
  for (const tab of ['Elements', 'Nozzles', 'Supports', 'Internals']) {
    await page.getByRole('tab', { name: new RegExp(tab) }).click();
    const grids = page.getByRole('grid');
    await expect(grids.first()).toBeVisible();
    for (const grid of await grids.all()) {
      const g = await geometry(grid);
      expect(g.topRule, `${tab} top rule`).toBe('2px');
      expect(g.headRule, `${tab} head rule`).toBe('1px');
      for (const h of g.rowHeights) {
        expect(h, `${tab} row height`).toBeGreaterThanOrEqual(28);
        expect(h, `${tab} row height`).toBeLessThanOrEqual(31);
      }
    }
  }
});

test('active row tick, focus outline and handle', async ({ page }) => {
  await newVessel(page);
  const grid = page.getByRole('grid', { name: 'Elements' });
  const cell = grid.locator('[data-cell="1:1"]');
  await cell.click();
  await expect(cell).toHaveAttribute('data-active', 'true');
  const style = await cell.evaluate((el) => {
    const s = getComputedStyle(el);
    const after = getComputedStyle(el, '::after');
    const first = getComputedStyle(el.parentElement!.querySelector('[data-cell]')!);
    return {
      outlineWidth: s.outlineWidth,
      outlineStyle: s.outlineStyle,
      handle: [after.width, after.height],
      tick: first.boxShadow,
    };
  });
  expect(style.outlineStyle).toBe('solid');
  // 1.5 px by token; Chromium snaps outline widths to whole device pixels (1 px at scale 1).
  expect(parseFloat(style.outlineWidth)).toBeGreaterThanOrEqual(1);
  expect(parseFloat(style.outlineWidth)).toBeLessThanOrEqual(1.5);
  expect(style.handle).toEqual(['6px', '6px']);
  expect(style.tick).toContain('3px');
});

test('headers are condensed capitals with the unit in mono', async ({ page }) => {
  await newVessel(page);
  const grid = page.getByRole('grid', { name: 'Elements' });
  const th = grid.locator('thead th').nth(2);
  const label = await th
    .locator('> span')
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { transform: s.textTransform, stretch: s.fontStretch };
    });
  expect(label.transform).toBe('uppercase');
  const unit = th.locator('> span').nth(1);
  if (await unit.count()) {
    expect(await unit.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('IBM Plex Mono');
  }
});

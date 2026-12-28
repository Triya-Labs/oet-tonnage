// M9 item 7 (ADR-0147): Weight and Material stay on a 1366 px screen. A column that says nothing in any row is left
// out, "More columns" brings it back, and a tab shows how many rows it holds.
import { expect, test, type Page } from '@playwright/test';

async function openSample(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
  await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
}

/** At 1366 px the tree is a drawer. */
async function show(page: Page, tag: string) {
  await page.locator('button[aria-controls="project-tree"]').click();
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })
    .click();
  await page.keyboard.press('Escape');
}

const heads = (page: Page, table: string) =>
  page
    .getByRole('grid', { name: table, exact: true })
    .getByRole('columnheader')
    .evaluateAll((ths) =>
      ths
        .map((th) => ({
          name: th.firstElementChild?.textContent ?? '',
          cut:
            th.getBoundingClientRect().right - th.closest('[data-schedule]')!.getBoundingClientRect().right,
        }))
        .filter((h) => h.name !== '' && h.name !== 'Row actions'),
    );

test('weight-and-material-stay-on-a-1366-screen', async ({ page }) => {
  await openSample(page);
  const out: string[] = [];
  for (const [tag, tab, table] of [
    ['V-101', 'Elements', 'Elements'],
    ['V-101', 'Nozzles', 'Nozzles'],
    ['V-101', 'Supports', 'Supports'],
    ['C-101', 'Elements', 'Elements'],
    ['C-101', 'Nozzles', 'Nozzles'],
    ['C-101', 'Internals', 'Internals'],
    ['C-101', 'Platforms', 'Platforms'],
    ['R-301', 'Piping/coils', 'Piping and coils'],
    ['R-301', 'Nozzles', 'Nozzles'],
    ['E-201', 'Nozzles', 'Nozzles'],
    ['E-401', 'Piping/coils', 'Piping and coils'],
    ['T-301', 'Nozzles', 'Nozzles'],
  ] as const) {
    await show(page, tag);
    await page.getByRole('tab', { name: tab, exact: true }).click();
    for (const h of await heads(page, table))
      if (/^(Weight|Material|Neck material)$/.test(h.name) && h.cut > 0)
        out.push(`${tag} ${tab}: ${h.name} ends ${Math.round(h.cut)} px outside`);
  }
  expect(out).toEqual([]);
});

test('empty-columns-are-left-out-and-come-back', async ({ page }) => {
  await openSample(page);
  await show(page, 'V-101');
  const names = async (table: string) => (await heads(page, table)).map((h) => h.name);
  await expect(page.getByRole('tab', { name: 'Nozzles', exact: true })).toHaveAttribute('data-rows', '7');

  // A drum without a cone: no small end, no crown and knuckle.
  const all = page.getByRole('button', { name: /^More columns/ });
  expect(await names('Elements')).not.toContain('Knuckle r');
  await all.click();
  expect(await names('Elements')).toContain('Knuckle r');
  await page.getByRole('button', { name: 'Fewer columns' }).click();
  expect(await names('Elements')).not.toContain('Knuckle r');

  // A torispherical head brings its columns with it.
  await page.getByRole('combobox', { name: 'Add element' }).selectOption({ label: 'Torispherical head' });
  expect(await names('Elements')).toContain('Knuckle r');

  // A nozzle column that is typed in stays after it is emptied again.
  await page.getByRole('tab', { name: 'Nozzles', exact: true }).click();
  expect(await names('Nozzles')).not.toContain('Facing');
  await all.click();
  await page.locator('[data-cell="0:6"]').click();
  await page.keyboard.type('RTJ');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Fewer columns' }).click();
  expect(await names('Nozzles')).toContain('Facing');
  await page.locator('[data-cell="0:6"]').click();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-cell="0:6"]')).toHaveText('—');
  expect(await names('Nozzles')).toContain('Facing');
});

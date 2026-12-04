// ADR-0113: the Professional skin, for readers who find the drawing look hard to read. Chosen in Settings like any
// style; it loads only its own face; it really is larger (body text, table figures, rows) and plain (sentence-case
// labels, no sheet numbers on tabs, a blue top bar whose menus keep the page colours); it does not draw the sketch
// in or tick the weights; and the workbench, Settings and an open menu pass axe in light and dark (the full sweep
// over every route is `a11y.spec.ts`, which loops over every style).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chooseStyle, expectStyle, withStyle } from './style-fixture';

async function openSample(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
  await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: /\bV-101\b/ })
    .click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await page.evaluate(() => document.fonts.ready);
}

const px = (v: string) => parseFloat(v);
// The WCAG A and AA rules, as the full sweep (a11y.spec.ts) runs them.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('professional-chosen-in-settings-loads-only-its-face-and-reads-larger', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (/\.woff2(\?|$)/.test(r.url())) fonts.push(new URL(r.url()).pathname);
  });
  await withStyle(page, 'drafting', 'light');
  await openSample(page);
  const grid = page.getByRole('grid', { name: 'Elements' });
  const before = {
    body: await page.evaluate(() => getComputedStyle(document.body).fontSize),
    row: (await grid.getByRole('row').nth(1).boundingBox())!.height,
  };
  expect(
    fonts.filter((f) => /atkinson/.test(f)),
    'no Professional face before it is chosen',
  ).toEqual([]);

  await page.getByRole('button', { name: 'Settings' }).click();
  await chooseStyle(page, 'Professional');
  await expectStyle(page, 'professional');
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => fonts.some((f) => /\/atkinson-hyperlegible-next-/.test(f))).toBe(true);
  expect(fonts.filter((f) => /\/(geist|archivo|source-serif-4|jetbrains-mono)-/.test(f))).toEqual([]);
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toMatch(/^"?Atkinson Hyperlegible Next Variable/);

  // Larger: body 13 → 15 px, table rows 30 → 38 px, figures in cells 12.5 → 15 px.
  expect(px(before.body)).toBe(13);
  expect(px(await page.evaluate(() => getComputedStyle(document.body).fontSize))).toBe(15);
  expect(before.row).toBeLessThan(32);
  expect((await grid.getByRole('row').nth(1).boundingBox())!.height).toBeGreaterThanOrEqual(37);
  const figure = grid.locator('td[data-kind="number"]').first();
  expect(px(await figure.evaluate((e) => getComputedStyle(e).fontSize))).toBe(15);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontVariantNumeric)).toBe('tabular-nums');

  // Plain: column heads in sentence case at full width, tabs without sheet numbers.
  const head = grid.locator('thead th span').first();
  await expect(head).toHaveText('Element');
  expect(await head.evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
  expect(await head.evaluate((e) => getComputedStyle(e).fontStretch)).toBe('100%');
  const tabBefore = await page
    .getByRole('tab', { name: 'Elements', exact: true })
    .evaluate((e) => getComputedStyle(e, '::before').content);
  expect(tabBefore).toBe('none');

  // The blue top bar; its menus keep the page's white sheet and dark text.
  const bar = page.locator('[data-ui="topbar"]');
  expect(await bar.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(11, 79, 156)');
  expect(await bar.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
  await page.getByRole('button', { name: 'Reports' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(15, 27, 45)');
  const results = await new AxeBuilder({ page }).withTags(TAGS).include('[role="menu"]').analyze();
  expect(results.violations).toEqual([]);
});

test('professional-has-no-draw-in-and-no-ticking', async ({ page }) => {
  await withStyle(page, 'professional', 'light');
  await openSample(page);
  // Switching equipment after a user action is what draws the sketch in elsewhere (ADR-0103); here nothing is drawn in.
  const sketch = page.getByRole('complementary', { name: 'Live panel' });
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: /\bC-101\b/ })
    .click();
  const drawn = await sketch.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const seen = () => document.querySelector('[data-draw]') !== null;
        let hit = seen();
        const id = setInterval(() => (hit ||= seen()), 10);
        setTimeout(() => {
          clearInterval(id);
          resolve(hit);
        }, 300);
      }),
  );
  expect(drawn, 'no sketch draw-in in Professional').toBe(false);
  for (const token of ['--dur-draw', '--dur-tick']) {
    const value = await page.evaluate(
      (t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim(),
      token,
    );
    expect(value, token).toMatch(/^0m?s$/);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`professional-${theme}-workbench-and-settings-pass-axe`, async ({ page }) => {
    await withStyle(page, 'professional', theme);
    await openSample(page);
    await expectStyle(page, 'professional');
    await page.mouse.move(0, 0);
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(
      page.getByRole('group', { name: 'Style' }).getByRole('radio', { checked: true }),
    ).toHaveValue('professional');
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
  });
}

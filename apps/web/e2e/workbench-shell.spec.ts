// M0 acceptance: the empty workbench shell loads from the production build, with the theme toggle,
// a strict CSP, no requests to any other origin, no accessibility violations in either theme, and
// it works offline once the service worker is installed.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Records console errors, CSP violations and every request that leaves the app's origin. */
function watch(page: Page, origin: string) {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) {
      problems.push(`external request: ${r.url()}`);
    }
  });
  return problems;
}

test('empty-workbench-shell', async ({ page, baseURL }) => {
  const problems = watch(page, new URL(baseURL!).origin);
  await page.goto('/');
  await expect(page).toHaveTitle('Tonnage');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Project tree' })).toBeVisible();
  // No project yet: the Home screen takes the editor's place.
  await expect(page.getByRole('main', { name: 'Home' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Live panel' })).toBeVisible();
  await expect(page.getByTestId('weight-fabrication')).toContainText('—');
  // The CSP from vite.config.ts is in the served page.
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'self'");
  // Self-hosted font, actually in use.
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('13px "IBM Plex Sans Variable"'))).toBe(true);
  // A face downloads only when text uses it, so ask for the mono face explicitly: it must load from this origin.
  expect(
    await page.evaluate(async () => (await document.fonts.load('500 13px "IBM Plex Mono"', '0')).length),
  ).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test('theme-toggle', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(7, 21, 42)');
  // The choice survives a reload and is applied before first paint by theme-init.js.
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('laptop-width-collapses-tree-and-docks-totals', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  // The equipment list has its own totals; the live panel belongs to an item.
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-101');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  const tree = page.getByRole('navigation', { name: 'Project tree' });
  expect((await tree.boundingBox())?.width).toBe(48);
  // Live panel is a closed drawer; the five totals stay on screen in the strip.
  await expect(page.getByRole('complementary', { name: 'Live panel' })).toBeHidden();
  await expect(page.getByTestId('totals-strip')).toBeVisible();
  await expect(page.getByTestId('totals-strip').locator('dt')).toHaveCount(5);
  await page.getByRole('button', { name: 'Show live panel' }).click();
  await expect(page.getByRole('complementary', { name: 'Live panel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Live panel' })).toBeHidden();
  // Never a page-level horizontal scroll.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
});

for (const theme of ['light', 'dark'] as const) {
  test(`no-axe-violations-${theme}`, async ({ page }) => {
    await page.goto('/');
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
      [],
    );
  });
}

test('works-offline-after-first-load', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('main', { name: 'Home' })).toBeVisible();
  await context.setOffline(false);
});

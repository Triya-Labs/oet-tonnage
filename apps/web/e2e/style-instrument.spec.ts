// M8 9b (ADR-0100): the Instrument panel skin is tokens + style-scoped CSS on the same layout. It must not move
// anything (bounding boxes equal Drafting sheet's within 1 px), must load its faces only when active, must keep the
// live panel a dark display in both themes with segmented gauges, and must pass axe in both themes.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectStyle, withStyle, type Style } from './style-fixture';

async function openSample(
  page: Page,
  style: Style,
  theme: 'light' | 'dark',
  size = { width: 1920, height: 1080 },
) {
  await page.setViewportSize(size);
  // The tour card would cover the workbench; a returning user has dismissed it.
  await page.addInitScript(() => {
    if (!localStorage.getItem('tonnage.ui'))
      localStorage.setItem(
        'tonnage.ui',
        JSON.stringify({ state: { tourDone: true, defaultUnitSystem: 'metric' }, version: 1 }),
      );
  });
  await withStyle(page, style, theme);
  await page.goto('/');
  await expectStyle(page, style);
  await page
    .getByRole('main', { name: 'Home' })
    .getByRole('button', { name: 'Open sample project', exact: true })
    .click();
  await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
  await page.evaluate(() => document.fonts.ready);
}

const HOOKS = ['topbar', 'tree', 'title-block', 'live-panel', 'weights', 'status'] as const;

async function boxes(page: Page) {
  const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const h of HOOKS) {
    const box = await page.locator(`[data-ui="${h}"]`).first().boundingBox();
    expect(box, h).not.toBeNull();
    out[h] = box!;
  }
  const tabs = await page.getByRole('tablist').first().boundingBox();
  out['tablist'] = tabs!;
  return out;
}

for (const size of [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
] as const) {
  test(`switching to Instrument panel moves no pane or strip at ${size.width}px`, async ({ page }) => {
    await openSample(page, 'drafting', 'light', size);
    const drafting = await boxes(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('combobox', { name: 'Style' }).selectOption('instrument');
    await expectStyle(page, 'instrument');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.fonts.ready);
    const instrument = await boxes(page);
    for (const key of Object.keys(drafting)) {
      const a = drafting[key]!;
      const b = instrument[key]!;
      // Panes and strips keep their position and size; the title block and tab strip keep their top and height
      // (their text is set in another face, so only their widths may differ with content, never their outer box).
      expect(Math.abs(a.x - b.x), `${key} x`).toBeLessThanOrEqual(1);
      expect(Math.abs(a.y - b.y), `${key} y`).toBeLessThanOrEqual(1);
      expect(Math.abs(a.width - b.width), `${key} width`).toBeLessThanOrEqual(1);
      expect(Math.abs(a.height - b.height), `${key} height`).toBeLessThanOrEqual(1);
    }
  });
}

function recordFonts(page: Page): string[] {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (/\.woff2(\?|$)/.test(r.url())) fonts.push(r.url().split('/').pop()!);
  });
  return fonts;
}

test('Drafting sheet downloads no Geist face', async ({ page }) => {
  const fonts = recordFonts(page);
  await openSample(page, 'drafting', 'light');
  expect(fonts.filter((f) => /geist/i.test(f))).toEqual([]);
  expect(fonts.some((f) => /plex/i.test(f))).toBe(true);
});

test('Instrument faces download only when the style is active', async ({ page }) => {
  const fonts = recordFonts(page);
  await openSample(page, 'instrument', 'light');
  expect(fonts.some((f) => /^geist-latin/.test(f))).toBe(true);
  expect(fonts.some((f) => /^geist-mono-latin/.test(f))).toBe(true);
  // Plex Mono is Drafting's face and Geist Mono covers every character the workbench shows.
  expect(fonts.filter((f) => /plex-mono/i.test(f))).toEqual([]);
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toMatch(/^"?Geist Variable/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`live panel is a dark display with segmented gauges (${theme})`, async ({ page }) => {
    await openSample(page, 'instrument', theme);
    const panel = page.locator('[data-ui="live-panel"]');
    const bg = await panel.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number) as [number, number, number];
    expect(Math.max(r, g, b), `display background ${bg}`).toBeLessThan(30);
    // Headline readout in the display accent (#4fe0ff); gauges are masked into segments.
    const total = panel.locator('[data-headline="true"] [data-live="true"] > span').first();
    await expect(total).toHaveCSS('color', 'rgb(79, 224, 255)');
    const mask = await panel
      .locator('[data-bar="fabrication"]')
      .evaluate(
        (el) =>
          getComputedStyle(el, '::before').maskImage || getComputedStyle(el, '::before').webkitMaskImage,
      );
    expect(mask).toContain('repeating-linear-gradient');
    // Tabs are a segmented control: a recessed well with the selected tab raised.
    const well = await page
      .getByRole('tablist')
      .first()
      .evaluate((el) => getComputedStyle(el).boxShadow);
    expect(well).not.toBe('none');
  });

  test(`workbench passes axe in Instrument panel (${theme})`, async ({ page }) => {
    await openSample(page, 'instrument', theme);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
}

// M8 item 10 (ADR-0100): the Workshop ticket skin. It re-skins the Drafting sheet layout, so: switching style moves
// none of the title block, the tabs or the live panel (within 1 px); a style's fonts are fetched only while it is
// active; the skin's signature details are drawn (serif totals, riveted nameplate, stamped maturity, perforated
// ticket edge); and its motion stops under `prefers-reduced-motion`.
import { expect, test, type Page } from '@playwright/test';
import { withStyle, expectStyle } from './style-fixture';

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

async function boxes(page: Page) {
  const targets: Record<string, ReturnType<Page['locator']>> = {
    titleBlock: page.getByRole('region', { name: 'Equipment title block' }),
    tabs: page.getByRole('tablist'),
    livePanel: page.getByRole('complementary', { name: 'Live panel' }),
  };
  const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const [name, loc] of Object.entries(targets)) {
    const box = await loc.boundingBox();
    expect(box, name).not.toBeNull();
    out[name] = box!;
  }
  return out;
}

const faceFiles = (urls: string[], re: RegExp) => urls.filter((u) => re.test(u));

test('workshop-switch-moves-nothing-and-loads-its-fonts-only-when-active', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (/\.woff2(\?|$)/.test(r.url())) fonts.push(r.url());
  });
  await withStyle(page, 'drafting', 'light');
  await openSample(page);
  await expectStyle(page, 'drafting');
  const drafting = await boxes(page);
  const WORKSHOP_FACES = /archivo|source-serif|jetbrains-mono/i;
  expect(faceFiles(fonts, /ibm-plex/i).length).toBeGreaterThan(0);
  expect(faceFiles(fonts, WORKSHOP_FACES), 'no Workshop face while Drafting sheet is active').toEqual([]);

  // Switch in Settings, as a person would.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: 'Style' }).selectOption('workshop');
  await expectStyle(page, 'workshop');
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() => faceFiles(fonts, /archivo/i).length, { message: 'Archivo loads once Workshop is active' })
    .toBeGreaterThan(0);
  expect(faceFiles(fonts, /source-serif/i).length).toBeGreaterThan(0);
  expect(faceFiles(fonts, /jetbrains-mono/i).length).toBeGreaterThan(0);
  expect(faceFiles(fonts, /geist/i), 'the other skin stays unloaded').toEqual([]);

  const workshop = await boxes(page);
  for (const name of Object.keys(drafting)) {
    const a = drafting[name]!;
    const b = workshop[name]!;
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(a[k] - b[k]), `${name}.${k}: ${a[k]} vs ${b[k]}`).toBeLessThanOrEqual(1);
    }
  }
});

test('workshop-draws-its-signature-details', async ({ page }) => {
  await withStyle(page, 'workshop', 'light');
  await openSample(page);
  await expectStyle(page, 'workshop');

  // Serif totals, in the live panel only; ids and numbers in JetBrains Mono; labels and tabs in Archivo.
  const total = page.getByTestId('weight-fabrication').locator('dd > span').first();
  await expect(total).toHaveCSS('font-family', /Source Serif 4/);
  await expect(page.getByRole('tab').first()).toHaveCSS('font-family', /Archivo/);
  await expect(page.getByRole('tab').first()).toHaveCSS('text-transform', 'uppercase');
  const tagInput = page.getByRole('textbox', { name: 'Tag' });
  await expect(tagInput).toHaveCSS('font-family', /JetBrains Mono/);
  await expect(page.getByRole('tab').first()).not.toHaveCSS('font-family', /Source Serif/);

  // The riveted nameplate: the first title-block cell paints four rivets (radial gradients) under its sheet colour.
  const cell = page.getByRole('region', { name: 'Equipment title block' }).locator('> *').first();
  const bg = await cell.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(bg.match(/radial-gradient/g)?.length).toBe(4);

  // The maturity is a stamp: rotated, outlined, capitals.
  const stamp = page.getByTestId('live-maturity');
  await expect(stamp).toHaveCSS('text-transform', 'uppercase');
  expect(await stamp.evaluate((el) => getComputedStyle(el).transform)).not.toBe('none');

  // The weight schedule is a ticket with a perforated top edge.
  const ticket = page.locator('section:has([data-testid="weight-fabrication"])');
  const edge = await ticket.evaluate((el) => getComputedStyle(el, '::before').backgroundImage);
  expect(edge).toContain('radial-gradient');
});

test('workshop-motion-stops-under-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withStyle(page, 'workshop', 'light');
  await openSample(page);
  await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]').click();
  await page.keyboard.type('16');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('weight-fabrication')).toHaveAttribute('data-wash', /a|b/);
  const durations = await page.evaluate(() =>
    [...document.querySelectorAll('[data-wash]')].map((el) => getComputedStyle(el).animationDuration),
  );
  expect(durations.length).toBeGreaterThan(0);
  for (const d of durations) expect(d).toBe('0s');
});

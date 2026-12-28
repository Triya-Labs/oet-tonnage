// M8 P (PRD §23, ADR-0109): the performance budget at run time. The size half is scripts/size-budget.mjs.
//
// 1. Interaction to live-panel update under 100 ms on the sample project's largest equipment (E-201, the AES
//    exchanger: the most result lines of the ten). Timed in the page, from the Enter that commits a cell to the
//    first frame-ready DOM mutation that shows the new fabrication total. CI runners are slower and shared, so the
//    gate there is twice the budget; the kernel's share is held to budget in a unit test
//    (src/perf/evaluate-budget.test.ts). The panel must never blank to "—" in between.
// 2. Lazy loading: on start the page fetches only the Drafting faces, no report generator, no PDF fonts and no
//    part editor; another style's faces load when that style is chosen; the generator and its fonts load when a
//    report is made. Service workers are blocked so only the page's own requests are seen (the worker precaches
//    everything in the background by design).
import { chooseStyle } from './style-fixture';
import { expect, test, type Page } from '@playwright/test';

const BUDGET_MS = 100;
const LIMIT_MS = process.env['CI'] ? 2 * BUDGET_MS : BUDGET_MS;

test.use({ serviceWorkers: 'block' });

async function openSample(page: Page) {
  await page.goto('/');
  await page
    .getByRole('main', { name: 'Home' })
    .getByRole('button', { name: 'Open sample project', exact: true })
    .click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
}

/** Arms the timers: Enter (capture, before the grid sees it) starts, the new total in the panel stops. */
async function arm(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __perf: { t0?: number; t1?: number; blank: boolean } };
    const dd = document.querySelector('[data-testid="weight-fabrication"] dd')!;
    const before = dd.textContent;
    const perf: { t0?: number; t1?: number; blank: boolean } = { blank: false };
    w.__perf = perf;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') perf.t0 = performance.now();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    const mo = new MutationObserver(() => {
      const text = dd.textContent ?? '';
      if (!/\d/.test(text)) perf.blank = true;
      else if (text !== before) {
        perf.t1 = performance.now();
        mo.disconnect();
        window.removeEventListener('keydown', onKey, { capture: true });
      }
    });
    mo.observe(dd, { subtree: true, characterData: true, childList: true });
  });
}

test('interaction-to-live-panel-under-100ms-on-the-largest-sample-equipment', async ({ page }) => {
  await openSample(page);
  await page.getByRole('navigation', { name: 'Project tree' }).getByRole('button', { name: /E-201/ }).click();
  // Flat head thickness (row 0, column 3), toggled between two values that move the rounded total.
  const cell = page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="0:3"]');
  const times: number[] = [];
  const values = ['40', '30', '40', '30', '40', '30', '40', '30', '40'];
  for (const [i, v] of values.entries()) {
    await arm(page);
    await cell.click();
    await page.keyboard.type(v);
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => (window as unknown as { __perf: { t1?: number } }).__perf.t1 !== undefined,
    );
    const { t0, t1, blank } = await page.evaluate(
      () => (window as unknown as { __perf: { t0: number; t1: number; blank: boolean } }).__perf,
    );
    expect(blank, `edit ${i + 1}: the panel blanked to "—" before the new total`).toBe(false);
    if (i > 0) times.push(t1 - t0); // the first edit warms the JIT
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  test.info().annotations.push({
    type: 'interaction-ms',
    description: `median ${median.toFixed(1)}; runs ${times.map((t) => t.toFixed(1)).join(', ')}`,
  });
  expect(
    median,
    `median ${median.toFixed(1)} ms; runs ${times.map((t) => t.toFixed(1)).join(', ')}`,
  ).toBeLessThan(LIMIT_MS);
});

test('lazy-loading-fonts-per-style-and-reports-on-demand', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(new URL(r.url()).pathname));
  const fonts = () => requested.filter((p) => /\.woff2$/.test(p));
  const any = (re: RegExp) => requested.some((p) => re.test(p));

  await openSample(page);
  await expect(page.locator('html')).toHaveAttribute('data-style', 'drafting');
  await page.evaluate(() => document.fonts.ready);
  // Datasets arrive as their own chunks after the shell, never in the entry.
  expect(any(/\/assets\/chunk-ds-/)).toBe(true);
  // Only the Drafting faces (Plex); no other style's faces, no generator, PDF fonts or part editor.
  expect(fonts().length).toBeGreaterThan(0);
  expect(fonts().filter((p) => !/\/ibm-plex-/.test(p))).toEqual([]);
  expect(any(/\/assets\/generate-/)).toBe(false);
  expect(any(/\.ttf$/)).toBe(false);
  expect(any(/\/assets\/PartEditor-/)).toBe(false);
  expect(any(/\/assets\/CustomPartSheet-/)).toBe(false);

  // Choosing Instrument panel fetches its faces then, and only then.
  await page.getByRole('button', { name: 'Settings' }).click();
  await chooseStyle(page, 'Instrument panel');
  await expect(page.locator('html')).toHaveAttribute('data-style', 'instrument');
  await expect.poll(() => fonts().some((p) => /\/geist-/.test(p))).toBe(true);
  expect(fonts().some((p) => /\/(archivo|source-serif-4|jetbrains-mono)-/.test(p))).toBe(false);
  await page.keyboard.press('Escape');

  // A PDF report loads the generator and its fonts on demand.
  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Weight report (PDF)', exact: true }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
  expect(any(/\/assets\/generate-/)).toBe(true);
  expect(any(/\/assets\/PlexSans-Regular-.*\.ttf$/)).toBe(true);
});

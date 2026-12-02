// M8 R6 (ADR-0103, UI-DESIGN §3): the motion layer. Everything moves only in answer to the user: weights tick and
// the changed row and cells wash after an edit, the fabrication delta chip shows for about 2 s, the sketch draws
// in when another equipment opens. Nothing moves on page load, nothing shifts the layout, and under
// `prefers-reduced-motion` every duration computes to 0 and the delta stays until the next edit.
import { expect, test, type Page } from '@playwright/test';

const IDS = ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const;

async function openSample(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
  await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
  await selectEquipment(page, 'V-101');
}

async function selectEquipment(page: Page, tag: string) {
  await page
    .getByRole('navigation', { name: 'Project tree' })
    .getByRole('button', { name: new RegExp(`\\b${tag}\\b`) })
    .click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('vessel-sketch')).toBeVisible();
}

/** Types a new shell thickness: the headline weight changes. */
async function editShell(page: Page, mm: string) {
  const grid = page.getByRole('grid', { name: 'Elements' });
  await grid.locator('[data-cell="1:3"]').click();
  await page.keyboard.type(mm);
  await page.keyboard.press('Enter');
}

/** Everything that moves in the live panel: its weight rows, bars and the delta slot. */
async function panelBoxes(page: Page) {
  const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
  const targets: [string, string][] = [
    ...IDS.map((id): [string, string] => [`row-${id}`, `[data-testid="weight-${id}"]`]),
    ...IDS.map((id): [string, string] => [`bar-${id}`, `[data-bar="${id}"]`]),
    ['heading', '#live-weights-h'],
    ['maturity', '[data-testid="live-maturity"]'],
    ['delta', '[data-delta]'],
    ['sketch', '[data-testid="sketch-frame"]'],
  ];
  for (const [name, sel] of targets) {
    const box = await page.locator(sel).first().boundingBox();
    expect(box, name).not.toBeNull();
    out[name] = box!;
  }
  return out;
}

test('nothing-animates-on-page-load', async ({ page }) => {
  await openSample(page);
  await editShell(page, '16'); // a user action, so the app will reopen this project
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await page.reload();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  await expect(page.getByTestId('vessel-sketch')).toBeVisible();
  await page.waitForTimeout(300);
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running')
      .map((a) => (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty),
  );
  expect(running).toEqual([]);
  await expect(page.locator('[data-wash], [data-draw], [data-tick]')).toHaveCount(0);
  await expect(page.locator('[data-delta]')).toHaveText('');
});

test('an-edit-ticks-washes-and-shows-the-delta-for-two-seconds-without-moving-anything', async ({ page }) => {
  await openSample(page);
  const fab = page.getByTestId('weight-fabrication');
  const before = await panelBoxes(page);
  const fabBefore = await fab.locator('dd span').first().textContent();

  // Record the transient states: the moving figure and the wash are short, so watch the DOM instead of polling.
  await page.evaluate(() => {
    const seen = { tick: [] as string[], wash: false, cellWash: false };
    (window as unknown as { __motion: typeof seen }).__motion = seen;
    const look = () => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-tick]'))
        seen.tick.push(el.dataset['tick']!);
      if (document.querySelector('[data-testid^="weight-"][data-wash]')) seen.wash = true;
      if (document.querySelector('td[data-wash]')) seen.cellWash = true;
    };
    new MutationObserver(look).observe(document.body, { subtree: true, attributes: true, childList: true });
  });

  await editShell(page, '20');
  const chip = page.locator('[data-delta]');
  await expect(chip).toHaveText(/^\+\d+\.\d\d t$/);
  const shownAt = Date.now();
  await expect(fab.locator('dd span').first()).not.toHaveText(fabBefore!);

  // While the chip shows, the layout is exactly what it was (the chip fills a fixed slot).
  const during = await panelBoxes(page);
  for (const id of IDS) expect(during[`row-${id}`], id).toEqual(before[`row-${id}`]);
  expect(during['heading']).toEqual(before['heading']);
  expect(during['maturity']).toEqual(before['maturity']);
  expect(during['delta']).toEqual(before['delta']);
  expect(during['sketch']).toEqual(before['sketch']);

  const seen = await page.evaluate(
    () => (window as unknown as { __motion: { tick: string[]; wash: boolean; cellWash: boolean } }).__motion,
  );
  expect(seen.wash).toBe(true);
  expect(seen.tick.length).toBeGreaterThan(0);
  // The wash on a changed table cell: the row's computed cells change with the shell thickness.
  expect(seen.cellWash).toBe(true);

  // The chip stays about 2 s (--dur-delta), then goes.
  await expect(chip).toHaveText('', { timeout: 4000 });
  const shown = Date.now() - shownAt;
  expect(shown).toBeGreaterThan(1500);
  expect(shown).toBeLessThan(3500);

  // At rest: the real figure is the final text, no moving figure, bars on the same boxes as the sizes allow.
  await expect(page.locator('[data-tick]')).toHaveCount(0);
  const after = await panelBoxes(page);
  for (const id of IDS) expect(after[`bar-${id}`], id).toEqual(before[`bar-${id}`]);
});

test('an-undo-shows-a-negative-delta', async ({ page }) => {
  await openSample(page);
  await editShell(page, '20');
  await expect(page.locator('[data-delta]')).toHaveText(/^\+/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-delta]')).toHaveText(/^−\d+\.\d\d t$/);
});

test('switching-equipment-draws-the-sketch-in-and-opening-it-does-not-change-weights', async ({ page }) => {
  await openSample(page);
  await page.evaluate(() => {
    const seen = { draw: false, len: 0, animation: '', duration: '' };
    (window as unknown as { __draw: typeof seen }).__draw = seen;
    const look = () => {
      const root = document.querySelector('[data-draw]');
      if (!root) return;
      seen.draw = true;
      const line = root.querySelector<SVGElement>('.sk-line');
      if (!line) return;
      const cs = getComputedStyle(line);
      seen.animation = cs.animationName;
      seen.duration = cs.animationDuration;
      seen.len = Math.max(seen.len, parseFloat(line.style.getPropertyValue('--len')) || 0);
    };
    new MutationObserver(look).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
  await selectEquipment(page, 'C-101');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __draw: { draw: boolean } }).__draw.draw))
    .toBe(true);
  const seen = await page.evaluate(
    () => (window as unknown as { __draw: { len: number; animation: string; duration: string } }).__draw,
  );
  expect(seen.animation).toBe('sk-draw');
  expect(seen.duration).toBe('0.42s');
  expect(seen.len).toBeGreaterThan(10);
  // After the run (420 ms + stagger) the mark is gone and the lines are as drawn: a plain solid stroke.
  await expect(page.locator('[data-draw]')).toHaveCount(0, { timeout: 3000 });
  const dash = await page
    .locator('[data-testid="vessel-sketch"] .sk-line')
    .first()
    .evaluate((el) => getComputedStyle(el).strokeDasharray);
  expect(dash).toBe('none');
  // Switching equipment is not an edit: no delta chip, no wash.
  await expect(page.locator('[data-delta]')).toHaveText('');
  await expect(page.locator('[data-testid^="weight-"][data-wash]')).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('every duration computes to zero and the delta stays until the next edit', async ({ page }) => {
    await openSample(page);
    await editShell(page, '20');
    const chip = page.locator('[data-delta]');
    await expect(chip).toHaveText(/^\+\d+\.\d\d t$/);
    const text = await chip.textContent();

    // Every element and pseudo-element: all animation and transition durations are 0.
    const nonZero = await page.evaluate(() => {
      const zero = (v: string) => v.split(',').every((d) => parseFloat(d) === 0);
      const bad: string[] = [];
      for (const el of document.querySelectorAll('body, body *')) {
        for (const pseudo of [null, '::before', '::after']) {
          const cs = getComputedStyle(el, pseudo);
          if (!zero(cs.animationDuration) || !zero(cs.transitionDuration))
            bad.push(
              `${el.tagName}.${(el as HTMLElement).className}${pseudo ?? ''}: ${cs.animationDuration} / ${cs.transitionDuration}`,
            );
        }
      }
      return bad.slice(0, 10);
    });
    expect(nonZero).toEqual([]);

    // Well past --dur-delta the chip is still there; a new edit replaces it.
    await page.waitForTimeout(2600);
    await expect(chip).toHaveText(text!);
    await editShell(page, '16');
    await expect(chip).toHaveText(/^−\d+\.\d\d t$/);

    // No tick and no draw-in either.
    await selectEquipment(page, 'C-101');
    await expect(page.locator('[data-draw], [data-tick]')).toHaveCount(0);
    await expect(chip).toHaveText('');
  });
});

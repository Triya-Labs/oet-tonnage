// M8 A (ADR-0108): the keyboard paths and focus visibility that axe cannot see. Story names: "tabs-by-keyboard",
// "dialogs-trap-and-return-focus", "focus-ring-on-every-stop", "live-panel-announces-politely". Table operations
// (every key of the grid) are covered in editable-table.spec.ts; this spec covers the rest of the shell.
import { expect, test, type Page } from '@playwright/test';
import { STYLES, withStyle, expectStyle } from './style-fixture';

async function openSample(page: Page) {
  await page.goto('/');
  await page
    .getByRole('main', { name: 'Home' })
    .getByRole('button', { name: 'Open sample project', exact: true })
    .click();
  await expect(page.getByRole('main', { name: 'Equipment editor' })).toBeVisible();
  // Dismiss the first-run tour; it is not what these tests are about.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour-card')).toBeHidden();
}

test('tabs-by-keyboard', async ({ page }) => {
  await openSample(page);
  const tablist = page.getByRole('tablist', { name: 'Equipment sections' });
  const tabs = tablist.getByRole('tab');
  const n = await tabs.count();
  expect(n).toBeGreaterThan(5);

  // Only the selected tab is in the tab order (roving tabindex); arrows, Home and End move and select.
  await tabs.first().focus();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tablist.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tabs.nth(n - 1)).toBeFocused();
  await expect(tabs.nth(n - 1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight'); // wraps
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(n - 1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

  // The panel is named by its tab, and Tab from the tab list lands in the panel, not on the next tab.
  const panel = page.getByRole('tabpanel');
  await expect(panel).toHaveAccessibleName(/./);
  await page.keyboard.press('Tab');
  const inPanel = await page.evaluate(() => {
    const el = document.activeElement;
    return !!el && !el.closest('[role="tablist"]');
  });
  expect(inPanel).toBe(true);
});

const DIALOGS: Array<{ opener: RegExp; name: RegExp | string }> = [
  { opener: /^Settings/, name: 'Settings' },
  { opener: /^Library/, name: /^Library/ },
  { opener: /^Data book/, name: 'Data book' },
  { opener: /^(Open )?Help/, name: /Help/ },
];

for (const d of DIALOGS) {
  test(`dialogs-trap-and-return-focus-${String(d.name).replace(/\W/g, '')}`, async ({ page }) => {
    await openSample(page);
    const opener = page.getByRole('button', { name: d.opener }).first();
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: d.name });
    await expect(dialog).toBeVisible();
    // Focus is inside at once and stays inside however far Tab and Shift+Tab go. A modal dialog makes the page behind
    // it inert; at the last stop the browser may hand focus to its own chrome (the body here), never to the page.
    const inside = () =>
      page.evaluate(
        () => document.activeElement === document.body || !!document.activeElement?.closest('dialog[open]'),
      );
    expect(await inside()).toBe(true);
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      expect(await inside(), `Tab ${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${i + 1}`).toBe(true);
    }
    // Escape closes, and focus goes back to the control that opened it.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test('menus-by-keyboard', async ({ page }) => {
  await openSample(page);
  for (const name of ['Package', 'Reports']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    // Focus moves into the menu; arrows move between items; Escape closes and returns to the trigger.
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

/** Describe a focus stop that shows no indicator of its own or through a focused ancestor (`:focus-within`). */
async function unringedStop(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const visible = (n: Element) => {
      const cs = getComputedStyle(n);
      const outline =
        cs.outlineStyle !== 'none' &&
        parseFloat(cs.outlineWidth) > 0 &&
        !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs.outlineColor);
      return outline || (cs.boxShadow !== 'none' && cs.boxShadow !== '');
    };
    let n: Element | null = el;
    for (let depth = 0; n && depth < 4; depth++, n = n.parentElement) {
      if ((n === el || n.matches(':focus-within')) && visible(n)) return null;
    }
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? '';
    return `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} "${label}" .${String(el.className).slice(0, 40)}`;
  });
}

for (const style of STYLES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`focus-ring-on-every-stop-${style}-${theme}`, async ({ page }) => {
      test.setTimeout(180_000);
      await withStyle(page, style, theme);
      await page.goto('/');
      await expectStyle(page, style);
      const problems: string[] = [];
      const walk = async (where: string, stops: number) => {
        // `:focus-visible` shows after keyboard focus only, so every stop is reached with the keyboard.
        for (let i = 0; i < stops; i++) {
          await page.keyboard.press('Tab');
          const bad = await unringedStop(page);
          if (bad) problems.push(`${where} #${i + 1}: ${bad}`);
        }
      };
      await walk('home', 25);
      await page
        .getByRole('main', { name: 'Home' })
        .getByRole('button', { name: 'Open sample project', exact: true })
        .click();
      await expect(page.getByRole('main', { name: 'Equipment editor' })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: /Elements/ }).focus();
      await walk('elements', 45);
      // A dialog, and a second tab with a table.
      await page.getByRole('button', { name: /^Settings/ }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
      await walk('settings', 30);
      await page.keyboard.press('Escape');
      expect(problems, 'focus stops with no visible indicator').toEqual([]);
    });
  }
}

test('live-panel-announces-politely', async ({ page }) => {
  await openSample(page);
  const status = page.getByTestId('live-announcement');
  // A polite status of its own, empty until something changes; the weight list itself is not a live region.
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toBeEmpty();
  await expect(page.locator('[data-ui="weights"][aria-live]')).toHaveCount(0);

  // Edit a number: one sentence naming the equipment and the five weights, after the edit pauses.
  // The first result for an equipment is not announced; wait for it so the edit below is a change.
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');
  const grid = page.getByRole('grid', { name: 'Elements' });
  const cell = grid.locator('[data-cell="1:3"]'); // a shell's thickness
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('40');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('weights:', { timeout: 5000 });
  await expect(status).toContainText('Fabrication');
});

// M9 item 7, acceptance (7): "No screen shows an id, a version or a code" (ADR-0146). Walks the sample project, one
// equipment of each type, through every tab and the windows an engineer opens, and reads all there is to read: text,
// labels, hover texts, pick lists and hints. The unit test `app/plainWords.test.ts` checks the words of the app's own
// strings; this one also sees what the calculation and the tables put on the screen.
import { expect, test, type Page } from '@playwright/test';

/** What gives away an id, a version or a name from the program. */
const CODES: readonly [string, RegExp][] = [
  ['id', /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i],
  ['version', /\bv?\d+\.\d+\.\d+\b/],
  ['table name', /\b(?!e\.g|i\.e)[a-z]+\.(?!tonnage|zip|xlsx|json|csv|pdf|com)[a-z][a-z0-9-]*\b/],
  ['program name', /\b[a-z]+[A-Z][a-z]+\b/],
  [
    'program name',
    /\b(plate-(rect|circle|polygon)|welded-(internal|external)|vessel-(horizontal|vertical)|test-water|tray-site|anchor-bolt)\b/,
  ],
  ['program name', /\b(GENERIC|undefined|null|NaN|\[object)\b/],
];

/** Every text on the screen, one entry per element or attribute, without the parts that are hidden. */
const texts = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out = new Set<string>();
    const add = (s: string | null | undefined) => s?.trim() && out.add(s.trim().replace(/\s+/g, ' '));
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('script, style')) continue;
      if (!(el instanceof HTMLOptionElement) && el.closest('select') === null && !el.checkVisibility())
        continue;
      for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) add(n.textContent);
      for (const a of ['title', 'aria-label', 'aria-description', 'placeholder', 'alt'])
        add(el.getAttribute(a));
      if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio') add(el.value);
    }
    return [...out];
  });

test.use({ actionTimeout: 10_000 });

/** Collects what it finds on every screen it is shown, so one run lists everything. */
function reader(page: Page) {
  const found = new Map<string, string>();
  return {
    read: async (where: string) => {
      for (const text of await texts(page))
        for (const [what, code] of CODES)
          if (code.test(text) && !found.has(text))
            found.set(text, `${where}: ${what} in “${text.slice(0, 200)}”`);
    },
    clean: () => expect([...found.values()]).toEqual([]),
  };
}

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
  await page.getByTestId('tour-card').getByRole('button', { name: 'Skip tour' }).click();
  return page.getByRole('navigation', { name: 'Project tree' });
}

test.describe.configure({ mode: 'parallel' });

for (const tags of [
  ['V-101', 'C-101', 'R-301'],
  ['E-201', 'E-301', 'E-401'],
  ['T-301', 'TK-501', 'S-401', 'AC-101'],
])
  test(`no-tab-shows-an-id-a-version-or-a-code-${tags[0]}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { read, clean } = reader(page);
    const tree = await openSample(page);
    for (const tag of tags) {
      await tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) }).click();
      const tabs = page.getByRole('tablist', { name: /./ }).getByRole('tab');
      for (const id of await tabs.evaluateAll((els) => els.map((e) => e.id))) {
        await page.locator(`[id="${id}"]`).click();
        await expect(page.locator(`[id="${id}"]`)).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
        await read(`${tag} ${id}`);
        // The pick lists of the first row: a list opens in its cell.
        for (const cell of await page
          .locator('[role="gridcell"][data-kind="select"][data-cell^="0:"]')
          .all()) {
          await cell.dblclick();
          await read(`${tag} ${id}, pick list`);
          await page.keyboard.press('Escape');
        }
      }
    }
    clean();
  });

test('no-window-shows-an-id-a-version-or-a-code', async ({ page }) => {
  test.setTimeout(120_000);
  const { read, clean } = reader(page);
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await read('home');
  const tree = await openSample(page);
  await tree.getByRole('button', { name: /\bV-101\b/ }).click();
  await page.getByRole('button', { name: /^Revisions/ }).click();
  await expect(page.getByRole('dialog', { name: /^Revisions/ })).toBeVisible();
  await read('revisions');
  await page.keyboard.press('Escape');
  for (const menu of ['File', 'Reports']) {
    await page.getByRole('button', { name: menu, exact: true }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await read(`menu ${menu}`);
    await page.keyboard.press('Escape');
  }
  await page.getByRole('tab', { name: 'Attachments' }).click();
  await page.getByRole('button', { name: 'Build your own part' }).click();
  await page.getByTestId('custom-part').getByRole('button', { name: 'Chimney tray' }).click();
  await read('custom part');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('data-book-open').click();
  const book = page.getByTestId('data-book');
  const tables = book.getByRole('navigation').getByRole('button');
  await expect(tables.nth(10)).toBeVisible();
  // A chapter opens its tables under it; the one before closes.
  const open = (name: string) =>
    tables.filter({ hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).click();
  const chapters = await tables.allTextContents();
  let opened = 0;
  for (const chapter of chapters) {
    await open(chapter);
    await read(`data book, ${chapter}`);
    for (const name of (await tables.allTextContents()).filter((x) => !chapters.includes(x))) {
      await open(name);
      await read(`data book, ${name}`);
      opened++;
    }
  }
  expect(opened).toBeGreaterThan(15);
  clean();
});

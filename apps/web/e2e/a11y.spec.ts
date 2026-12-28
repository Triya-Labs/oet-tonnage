// M8 A (ADR-0108): one axe sweep over every route of the app, in every style (four since ADR-0113) and both themes. A "route" is a
// screen state a user can reach: Home, every tab of every equipment type in the sample project, the tour card, the
// menus and every dialog. The spec collects every violation and fails once, listing each (style, theme, route, rule,
// nodes), so one run shows the whole backlog. WCAG 2.0/2.1 A and AA rules, zero tolerance (not only serious/critical).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { STYLES, withStyle, expectStyle, type Style } from './style-fixture';
import { openNewPart } from './partEditor';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

class Sweep {
  readonly failures: string[] = [];
  routes = 0;
  constructor(
    private readonly page: Page,
    private readonly label: string,
  ) {}

  /** Analyse the page now (or `scope`) and record any violation under `route`. */
  async check(route: string, scope?: string, disable: string[] = []): Promise<void> {
    await this.page.evaluate(() => document.fonts.ready);
    // Let finite animations (the sketch draw-in fades text in) end: a half-transparent label is not a finding.
    await this.page
      .waitForFunction(
        () =>
          document
            .getAnimations()
            .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
        null,
        { timeout: 4000 },
      )
      .catch(() => undefined);
    let builder = new AxeBuilder({ page: this.page }).withTags(TAGS);
    if (scope) builder = builder.include(scope);
    if (disable.length > 0) builder = builder.disableRules(disable);
    const { violations } = await builder.analyze();
    this.routes++;
    if (process.env['A11Y_VERBOSE']) console.log(`${this.label} ${this.routes} ${route}`);
    for (const v of violations) {
      this.failures.push(
        `${this.label} · ${route} · ${v.id} (${v.impact}): ${v.nodes
          .slice(0, 4)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
      );
    }
  }
}

async function openSample(page: Page) {
  await page.goto('/');
  await page
    .getByRole('main', { name: 'Home' })
    .getByRole('button', { name: 'Open sample project', exact: true })
    .click();
  await expect(page.getByRole('main', { name: 'Equipment editor' })).toBeVisible();
  // The tour starts at once; it is a route of its own, then dismissed so it does not cover the rest.
}

// A wrong selector fails in seconds instead of running out the whole test.
test.use({ actionTimeout: 10_000 });

// Each sweep takes about 3 min and starts from its own `page.goto('/')` with its own style and theme, so the sweeps are
// independent. Run them in parallel across workers: serially in one worker the eight sweeps (four styles × two themes)
// took about 27 min and pushed CI's check job past its 30-min cap (#208).
test.describe.configure({ mode: 'parallel' });

for (const style of STYLES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe-every-route-${style}-${theme}`, async ({ page }) => {
      test.setTimeout(600_000);
      const sweep = new Sweep(page, `${style}/${theme}`);
      await withStyle(page, style as Style, theme);
      await page.goto('/');
      await expectStyle(page, style);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      // Home with no project: the empty register and the sample call-out.
      await sweep.check('home-empty');
      await openSample(page);

      // The tour card (step 1) over the first equipment.
      await expect(page.getByTestId('tour-card')).toBeVisible();
      await sweep.check('tour-card');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('tour-card')).toBeHidden();

      // Every tab of every equipment (one per type) in the sample project.
      const tree = page.getByRole('navigation', { name: 'Project tree' });
      const tags = [
        'V-101',
        'C-101',
        'R-301',
        'E-201',
        'E-301',
        'E-401',
        'T-301',
        'TK-501',
        'S-401',
        'AC-101',
      ];
      for (const tag of tags) {
        await tree.getByRole('button', { name: new RegExp(`\\b${tag}\\b`) }).click();
        const tabs = page.getByRole('tablist', { name: /./ });
        const names = await tabs.getByRole('tab').evaluateAll((els) => els.map((e) => e.id));
        for (const id of names) {
          await page.locator(`[id="${id}"]`).click();
          await expect(page.locator(`[id="${id}"]`)).toHaveAttribute('aria-selected', 'true');
          await sweep.check(`${tag}/${id}`);
        }
      }

      // Home with the sample project open (the register has a row), then back to the workbench.
      await page.getByTestId('home-toggle').click();
      const home = page.getByRole('main', { name: 'Home' });
      await expect(home).toBeVisible();
      await expect(home.getByRole('button', { name: /^Open Sample project/ })).toBeVisible(); // the saved row
      await sweep.check('home-with-project');
      await page.getByTestId('home-toggle').click();

      // Menus.
      for (const menu of ['Package', 'Reports']) {
        await page.getByRole('button', { name: menu, exact: true }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        // An open menu is a popover over the page: it covers parts of controls under it, which the target-size rule
        // reads as undersized targets. Those controls are checked in every other route; the menu itself here.
        await sweep.check(`menu-${menu}`, undefined, ['target-size']);
        await sweep.check(`menu-${menu}-targets`, '[role="menu"]');
        await page.keyboard.press('Escape');
      }

      // Dialogs reached from the top bar.
      const dialogs: Array<[string, string, string | RegExp]> = [
        ['Settings', 'Settings', 'Settings'],
        ['Help', 'Help', /Help/],
        ['Library', 'Library', /^Library/],
      ];
      for (const [button, route, name] of dialogs) {
        await page
          .getByRole('button', { name: new RegExp(`^${button}`) })
          .first()
          .click();
        const dialog = page.getByRole('dialog', { name });
        await expect(dialog).toBeVisible();
        await sweep.check(`dialog-${route}`);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }

      // Packs, from Settings.
      await page
        .getByRole('button', { name: /^Settings/ })
        .first()
        .click();
      await page.getByRole('button', { name: 'Manage packs…' }).click();
      await expect(page.getByRole('dialog', { name: 'Standard packs' })).toBeVisible();
      await sweep.check('dialog-Packs');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');

      // Quick-start dialogs, one per equipment group in the tree.
      const adds = page.getByRole('button', { name: /^Add an equipment to/ });
      const groupCount = await adds.count();
      for (let i = 0; i < groupCount; i++) {
        const label = (await adds.nth(i).getAttribute('aria-label')) ?? `group ${i}`;
        await adds.nth(i).click();
        const dialog = page.getByRole('dialog', { name: 'New equipment' });
        await expect(dialog).toBeVisible();
        await sweep.check(`quick-start/${label}`);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }

      // Package dialogs, revisions, the thickness helper and the part editor.
      for (const [item, name] of [
        ['Export package…', /Export package/],
        ['Import package…', /Import package/],
        ['Compare packages…', /Compare/],
      ] as const) {
        await page.getByRole('button', { name: 'Package', exact: true }).click();
        await page.getByRole('menuitem', { name: item }).click();
        const dialog = page.getByRole('dialog', { name });
        await expect(dialog).toBeVisible();
        await sweep.check(`dialog-${item}`);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }
      await tree.getByRole('button', { name: /\bV-101\b/ }).click();
      await page.getByRole('button', { name: /^Revisions/ }).click();
      await expect(page.getByRole('dialog', { name: /^Revisions/ })).toBeVisible();
      await sweep.check('dialog-Revisions');
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Elements' }).click();
      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="1:3"]').click();
      await page.keyboard.press('Alt+Enter');
      await expect(page.getByRole('dialog', { name: 'Quick thickness (preliminary)' })).toBeVisible();
      await sweep.check('dialog-Thickness-helper');
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Attachments' }).click();
      await page.getByRole('button', { name: 'Build your own part' }).click();
      const sheet = page.getByTestId('custom-part');
      await sheet.getByRole('button', { name: 'Chimney tray' }).click();
      await sheet.getByRole('button', { name: 'Your own outline', exact: true }).click();
      await sweep.check('custom-part');
      await page.getByRole('button', { name: 'Done' }).click();
      await openNewPart(page);
      await sweep.check('part-editor');

      expect(sweep.failures, `${sweep.routes} routes swept`).toEqual([]);
    });
  }
}

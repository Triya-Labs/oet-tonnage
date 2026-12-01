// `pnpm screenshots` writes the set every UI PR attaches (docs/UI-DESIGN.md §7) to apps/web/screenshots/.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
] as const;

for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`workbench ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      // A column from the quick-start dialog (M3.3): the dialog, then the Elements tab with the sketch.
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
      await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('50');
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/quick-start-${size.width}x${size.height}-${theme}.png` });
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('textbox', { name: 'Service' }).fill('Debutaniser');
      await page.getByRole('combobox', { name: 'Maturity' }).selectOption('preliminary');
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
      // Hover the shell row so the sketch shows its highlighted element.
      await page.getByRole('grid', { name: 'Elements' }).locator('[data-cell="2:2"]').hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/workbench-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// EditableTable in the component lab (M3.1): an invalid cell with its message, the type-ahead list
// open on another cell, and the paste column-mapping dialog.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`editable-table ${size.width}x${size.height} ${theme}`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize(size);
      await page.goto('/lab.html');
      if (theme === 'dark') await page.getByRole('checkbox', { name: 'Dark theme' }).check();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const cell = (r: number, c: number) => page.locator(`[data-cell="${r}:${c}"]`);
      await cell(1, 0).dblclick();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('N1');
      await page.keyboard.press('Enter');
      await cell(2, 2).click();
      await page.keyboard.type('1');
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/editable-table-${size.width}x${size.height}-${theme}.png` });

      await page.keyboard.press('Escape');
      await page.evaluate(() =>
        navigator.clipboard.writeText(
          'Nozzle\tSize\tRating\tProjection (mm)\r\nN20\t6\t300\t200\r\nN21\t4\t300\t200\r\n',
        ),
      );
      await page.keyboard.press('ControlOrMeta+V');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.screenshot({
        path: `screenshots/editable-table-paste-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}

// Reports menu (M3 item 7) open over the workbench, with an equipment selected.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`reports-menu ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('textbox', { name: 'Project name' }).fill('Hydrocracker revamp');
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const quickStart = page.getByRole('dialog', { name: 'New equipment' });
      await quickStart.getByRole('textbox', { name: 'Tag' }).fill('V-101');
      await quickStart.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('button', { name: 'Reports' }).click();
      await expect(page.getByRole('menuitem', { name: 'Weight report (PDF)' })).toBeFocused();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/reports-menu-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Nozzles, Supports and Settings tabs (M3.4) on a quick-started column: nozzles pasted from a datasheet list,
// marks and supports in the sketch, then the Settings overrides.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`nozzles-supports-settings ${size.width}x${size.height} ${theme}`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-101');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('24000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);

      await page.getByRole('tab', { name: 'Nozzles' }).click();
      const grid = page.getByRole('grid', { name: 'Nozzles' });
      await page.getByRole('button', { name: 'Add row' }).click();
      await grid.locator('[data-cell="0:0"]').click();
      const header = 'Mark\tQty\tNPS\tClass\tFlange\tSch\tElevation\tOrientation\tBlind\tDavit';
      const rows = [
        'M1\t1\t24\t150\tWN\tSTD\t3000\t90\tY\tY',
        'N1\t1\t10\t300\tWN\t40\t22000\t270\tN\tN',
        'N2\t1\t6\t300\tWN\t40\t16000\t90\tN\tN',
        'N3\t2\t4\t300\tWN\t40\t12000\t270\tN\tN',
        'N4\t1\t3\t150\tSO\t40\t8000\t90\tN\tN',
        'N5\t1\t2\t150\tWN\t80\t5000\t270\tN\tN',
      ];
      await page.evaluate(
        (text) => navigator.clipboard.writeText(text),
        [header, ...rows].join('\r\n') + '\r\n',
      );
      await page.keyboard.press('ControlOrMeta+V');
      await page
        .getByRole('dialog', { name: 'Map pasted columns' })
        .getByRole('button', { name: 'Paste rows' })
        .click();
      await expect(grid.locator('[data-cell="0:0"]')).toHaveText('M1');
      await page.getByRole('tab', { name: 'Elements' }).focus();
      await grid.locator('[data-cell="3:3"]').hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/nozzles-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('tab', { name: 'Supports' }).click();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/supports-${size.width}x${size.height}-${theme}.png` });

      await page.getByRole('tab', { name: 'Settings' }).click();
      const allowance = page.getByRole('grid', { name: 'Allowance overrides' });
      await allowance.locator('[data-cell="1:1"]').click();
      await page.keyboard.type('12');
      await page.keyboard.press('Enter');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/settings-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Liquids and hydrotest (M3.6): a horizontal drum with an operating liquid at 60 %, the hydrotest row and
// the displacement list, under the Elements table.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`liquids ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-201');
      await dialog.getByRole('radio', { name: 'Horizontal' }).check();
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      // Create is enabled once the datasets have loaded; Enter before that does nothing.
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Create' }).click();
      const panel = page.getByTestId('liquids-panel');
      await panel.getByRole('button', { name: 'Add row' }).first().click();
      const grid = panel.getByRole('grid', { name: 'Operating liquids' });
      await grid.locator('[data-cell="0:3"]').click();
      await page.keyboard.type('800');
      await page.keyboard.press('Enter');
      await grid.locator('[data-cell="0:2"]').click();
      await page.keyboard.type('60');
      await page.keyboard.press('Enter');
      await expect(grid.locator('[data-cell="0:5"]')).not.toHaveText('—');
      await panel.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/liquids-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Piping/coils tab (M3.5): a helical coil with fluid and a pipe run with fittings, beside the sketch.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`piping ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('R-201');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('4000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      // Create is enabled once the datasets have loaded; Enter before that does nothing.
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('tab', { name: 'Piping/coils' }).click();
      const grid = page.getByRole('grid', { name: 'Piping and coils' });
      const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
      await page.getByRole('button', { name: 'Add row' }).first().click();
      await cell(0, 0).click();
      await page.keyboard.type('helical');
      await page.keyboard.press('Enter');
      await cell(0, 20).click();
      await page.keyboard.type('800');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Add row' }).first().click();
      await cell(1, 0).click();
      await page.keyboard.type('pipe run');
      await page.keyboard.press('Enter');
      await cell(1, 1).click();
      await page.keyboard.type('Dip pipe');
      await page.keyboard.press('Enter');
      await cell(1, 11).click();
      await page.keyboard.type('4');
      await page.keyboard.press('Enter');
      await cell(1, 13).click();
      await page.keyboard.type('1');
      await page.keyboard.press('Enter');
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await expect(cell(0, 22)).not.toHaveText('—');
      await expect(cell(1, 22)).not.toHaveText('—');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/piping-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Attachments tab (M3.5): lifting lugs, a trunnion pair and a loose agitator weight.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`attachments ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('V-301');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('4000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('12');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('12');
      // Create is enabled once the datasets have loaded; Enter before that does nothing.
      await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Create' }).click();
      await page.getByRole('tab', { name: 'Attachments' }).click();
      const grid = page.getByRole('grid', { name: 'Attachments and loose weights' });
      const cell = (r: number, c: number) => grid.locator(`[data-cell="${r}:${c}"]`);
      await page.getByRole('button', { name: 'Add row' }).first().click();
      await cell(0, 3).click();
      await page.keyboard.type('2');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Add row' }).first().click();
      await cell(1, 0).click();
      await page.keyboard.type('loose');
      await page.keyboard.press('Enter');
      await cell(1, 2).click();
      await page.keyboard.type('Agitator');
      await page.keyboard.press('Enter');
      await cell(1, 7).click();
      await page.keyboard.type('650');
      await page.keyboard.press('Enter');
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await expect(cell(0, 9)).not.toHaveText('—');
      await expect(cell(1, 9)).not.toHaveText('—');
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/attachments-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Insulation/lining tab (M3.5): the quick-start layer, a second layer on the heads only, a lining, and the
// insulation drawn in the sketch with the first layer's row hovered.
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`insulation ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
      const dialog = page.getByRole('dialog', { name: 'New equipment' });
      await dialog.getByRole('textbox', { name: 'Tag' }).fill('C-301');
      await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('1800');
      await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('9000');
      await dialog.getByRole('textbox', { name: /Shell thickness/ }).fill('14');
      await dialog.getByRole('textbox', { name: /Head thickness/ }).fill('16');
      await dialog.getByRole('textbox', { name: /Insulation thickness/ }).fill('80');
      await page.keyboard.press('Enter');
      await page.getByRole('tab', { name: 'Insulation/lining' }).click();
      const ins = page.getByRole('grid', { name: 'Insulation', exact: true });
      const lin = page.getByRole('grid', { name: 'Lining', exact: true });
      await page.getByTestId('insulation-table').getByRole('button', { name: 'Add row' }).first().click();
      await ins.locator('[data-cell="1:0"]').click();
      await page.keyboard.type('heads');
      await page.keyboard.press('Enter');
      await ins.locator('[data-cell="1:3"]').click();
      await page.keyboard.type('40');
      await page.keyboard.press('Enter');
      await page.getByTestId('lining-table').getByRole('button', { name: 'Add row' }).first().click();
      await lin.locator('[data-cell="0:1"]').click();
      await page.keyboard.type('3');
      await page.keyboard.press('Enter');
      await lin.locator('[data-cell="0:2"]').click();
      await page.keyboard.type('8000');
      await page.keyboard.press('Enter');
      await page
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await expect(lin.locator('[data-cell="0:6"]')).not.toHaveText('—');
      await ins.locator('[data-cell="0:1"]').hover();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/insulation-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

// Home screen and settings dialog (M3 item 10).
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`home-settings ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      for (const name of ['Hydrocracker revamp', 'Gas plant drums']) {
        await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
        await page.getByRole('textbox', { name: 'Project name' }).fill(name);
        await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
        await page.getByTestId('home-toggle').click();
      }
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.mouse.move(0, size.height - 1);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/home-${size.width}x${size.height}-${theme}.png` });
      await page.getByRole('button', { name: 'Settings' }).click();
      await expect(page.getByTestId('settings-datasets')).toBeVisible();
      await page.screenshot({
        path: `screenshots/settings-dialog-${size.width}x${size.height}-${theme}.png`,
      });
    });
  }
}

// Sample project with the tour's first step (M3 item 10).
for (const size of SIZES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`sample-tour ${size.width}x${size.height} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await page.getByRole('main').getByRole('button', { name: 'Open sample project', exact: true }).click();
      if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('totals-strip').locator('dd[data-live="true"]')).toHaveCount(5);
      await expect(page.getByTestId('tour-card')).toBeVisible();
      await page.mouse.move(size.width - 1, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `screenshots/sample-tour-${size.width}x${size.height}-${theme}.png` });
    });
  }
}

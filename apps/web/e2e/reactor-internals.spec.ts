// M4 acceptance (ROADMAP M4, TESTING §2, ADR-0054): the `reactor-internals` reference case passes from a package made
// in the app. The bare vessel (body, liquid, hydrotest) is opened from a package; its three internals are built on the
// custom part sheet (M9 step 7: shapes, named sizes, sizes pasted as a table), exported, and checked by the kernel's
// reference harness (`tonnage-cli ref reference-cases/reactor-internals --package <zip>`) against the hand-derived
// expected.json.
import { readPackage } from '@oet/tonnage-core';
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { bareReactorPackage, CLI, REACTOR_CASE_DIR, TSX } from './reactor-internals-fixture';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const sheetOf = (page: Page) => page.getByTestId('custom-part');
const kgOf = (text: string | null) => parseFloat(text!.replace(/[^\d.-]/g, ''));

/** A piece and the text of its boxes, in the order they are shown. */
async function addPiece(page: Page, n: number, shape: string, boxes: Record<string, string>) {
  const sheet = sheetOf(page);
  await sheet
    .getByRole('navigation', { name: 'Add a piece' })
    .getByRole('button', { name: shape, exact: true })
    .click();
  const piece = sheet.getByRole('listitem', { name: `Piece ${n}:` });
  for (const [name, text] of Object.entries(boxes)) {
    const box = piece.getByRole('textbox', { name, exact: true });
    await box.fill(text);
    await box.press('Tab');
  }
  await expect(piece.getByRole('alert')).toHaveCount(0);
}

async function addSizes(page: Page, sizes: readonly [name: string, kind: string, value: string][]) {
  const sheet = sheetOf(page);
  for (const [i, [name, kind, value]] of sizes.entries()) {
    await sheet.getByRole('button', { name: 'Add a size' }).click();
    await sheet.getByRole('textbox', { name: 'Name of the size' }).nth(i).fill(name);
    await sheet.getByRole('combobox', { name: 'What it is' }).nth(i).selectOption({ label: kind });
    const box = sheet.getByRole('textbox', { name, exact: true });
    await box.fill(value);
    await box.press('Tab');
  }
}

/** The rows of a table as copied from Excel, without its heading. */
async function pasteTable(page: Page, rows: string[][]) {
  const grid = sheetOf(page).getByTestId('part-tables').getByRole('grid');
  await grid.locator('[data-cell="0:0"]').click();
  await page.evaluate((t) => navigator.clipboard.writeText(t), rows.map((r) => r.join('\t')).join('\r\n'));
  await page.keyboard.press('ControlOrMeta+V');
  await page
    .getByRole('dialog', { name: 'Map pasted columns' })
    .getByRole('button', { name: 'Paste rows' })
    .click();
  await expect(grid.locator('tbody tr')).toHaveCount(rows.length);
}

async function build(page: Page, name: string, make: () => Promise<void>, kg: number, forAll = false) {
  const sheet = sheetOf(page);
  await page.getByRole('button', { name: 'Build your own part' }).click();
  await sheet.getByRole('textbox', { name: 'Name of the part' }).fill(name);
  await make();
  await expect
    .poll(async () => Math.abs(kgOf(await sheet.getByTestId('part-kg').textContent()) / kg - 1))
    .toBeLessThan(0.002);
  if (forAll) {
    await sheet.getByRole('button', { name: 'Save for all my projects' }).click();
    await expect(sheet.getByTestId('part-saved')).toContainText('for all your projects');
  }
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
}

test('reactor-internals-from-a-ui-authored-package', async ({ page }) => {
  test.setTimeout(120_000);
  // 1. The bare vessel R-101 from the case: 4000 ID × 24, 12 000 TL–TL, liquid 7000 mm, hydrotested full.
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Open a project file' });
  await importDialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await bareReactorPackage());
  await expect(importDialog.getByTestId('import-equipment')).toContainText('R-101');
  await importDialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(importDialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('R-101');
  await page.getByRole('tab', { name: 'Internals' }).click();

  // 2. The three parts, with the case's sizes (README §2 to §4). The dome is the exact sphere zone here, 0.003 % above
  //    the case's eight chords: 1207.6 + seat ring 192.4 = 1399.9 kg.
  await build(
    page,
    'Internal dome with central hole',
    async () => {
      await addPiece(page, 1, 'Dome with a hole', {
        'Inside radius of dome': '8000',
        'Outside dia': '=Shell ID',
        'Hole at top': '2000',
        Thickness: '16',
      });
      await addPiece(page, 2, 'Ring', {
        'Outside dia': '=Shell ID',
        'Inside dia': '=Shell ID - 200',
        Thickness: '20',
      });
    },
    1399.9,
  );

  // Table `ring_dims`: rows from 0, 2500 and 3500 up, so up to 2499 and 3499, and larger. At 4000 the last row is used.
  await build(
    page,
    'Packing support ring and beams',
    async () => {
      await addSizes(page, [
        ['Ring width', 'Length', '60'],
        ['Ring thickness', 'Length', '10'],
        ['Number of beams', 'Number of', '2'],
        ['Beam depth', 'Length', '150'],
        ['Beam thickness', 'Length', '10'],
      ]);
      await sheetOf(page).getByRole('button', { name: 'Take sizes from a table' }).click();
      await pasteTable(page, [
        ['2499', '60', '10', '2', '150', '10'],
        ['3499', '80', '12', '3', '200', '12'],
        ['and larger', '100', '16', '4', '250', '16'],
      ]);
      await expect(sheetOf(page).getByTestId('table-row-used')).toHaveText(
        'Shell ID is 4000 mm here, so the last row is used.',
      );
      await addPiece(page, 1, 'Ring', {
        'Outside dia': '=Shell ID',
        'Inside dia': '=Shell ID - 2*Ring width',
        Thickness: '=Ring thickness',
      });
      await addPiece(page, 2, 'Plate', {
        Length: '=Shell ID - 20',
        Width: '=Beam depth',
        Thickness: '=Beam thickness',
        Quantity: '=Number of beams',
      });
    },
    653.78,
  );

  // Table `vb_dims`, matched exactly on the outlet size; kept for all projects as well.
  await build(
    page,
    'Vortex breaker (radial blades and cover)',
    async () => {
      await addSizes(page, [
        ['Outlet size', 'Number of', '8'],
        ['Blade height', 'Length', '100'],
        ['Plate thickness', 'Length', '6'],
      ]);
      const sheet = sheetOf(page);
      await sheet.getByRole('button', { name: 'Take sizes from a table' }).click();
      const table = sheet.getByTestId('part-tables');
      await table.getByRole('checkbox', { name: 'Outlet size' }).uncheck();
      await table
        .getByRole('combobox', { name: 'The row is picked by' })
        .selectOption({ label: 'Outlet size' });
      await pasteTable(page, [
        ['4', '150', '6'],
        ['6', '200', '8'],
        ['8', '250', '10'],
        ['10', '300', '10'],
      ]);
      await expect(table.getByTestId('table-row-used')).toHaveText(
        'Outlet size is 8 here, so that row is used.',
      );
      await addPiece(page, 1, 'Plate', {
        Length: '=Outlet size*25.4',
        Width: '=Blade height',
        Thickness: '=Plate thickness',
        Quantity: '4',
      });
      await addPiece(page, 2, 'Disc', { Diameter: '=2*Outlet size*25.4', Thickness: '=Plate thickness' });
    },
    26.13,
    true,
  );

  // 3. Live panel: fabrication 41 022.36 kg (README §6), shown in tonnes.
  await expect(page.getByRole('grid', { name: 'Internals' }).locator('tbody tr')).toHaveCount(3);
  const fabrication = page.getByTestId('weight-fabrication').locator('dd');
  await expect(fabrication).toHaveAttribute('data-live', 'true');
  await expect(fabrication).toHaveText(/^41\.02\s*t/);

  // 4. Export the package from the app.
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a file…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Save as a file' });
  await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  const pkg = readPackage(new Uint8Array(await readFile((await download.path())!)));
  expect(pkg.ok).toBe(true);
  if (!pkg.ok) return;
  expect(pkg.package.project.scoped.parts.map((p) => p.name).sort()).toEqual([
    'Internal dome with central hole',
    'Packing support ring and beams',
    'Vortex breaker (radial blades and cover)',
  ]);

  // 5. The kernel's reference harness on the exported package, against the case's hand-derived expected.json.
  const zip = test.info().outputPath('reactor-ui.tonnage.zip');
  await download.saveAs(zip);
  let out: string;
  try {
    out = execFileSync(TSX, [CLI, 'ref', REACTOR_CASE_DIR, '--package', zip], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    throw new Error(`tonnage-cli ref failed:\n${err.stdout ?? ''}\n${err.stderr ?? ''}`, { cause: e });
  }
  expect(out).toMatch(/PASS reactor-internals from reactor-ui\.tonnage\.zip/);
  expect(out).toMatch(/1 of 1 case\(s\) passed/);
});

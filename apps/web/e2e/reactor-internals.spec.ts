// M4 acceptance (ROADMAP M4, TESTING §2, ADR-0054): the `reactor-internals` reference case passes from a package
// authored in the UI. The bare vessel (body, liquid, hydrotest) is opened from a package; the three custom parts
// are authored in the part editor — inputs with a shell.ID binding, a revolve profile of expression points, a
// step and an exact lookup table imported from CSV, expression quantities — saved to the project and to the
// library, placed on the Internals tab, exported, and checked by the kernel's reference harness
// (`tonnage-cli ref reference-cases/reactor-internals --package <zip>`) against the hand-derived expected.json.
import { readPackage } from '@oet/tonnage-core';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { bareReactorPackage, CLI, REACTOR_CASE_DIR, TSX } from './reactor-internals-fixture';
import { closeLibrary, openNewPart } from './partEditor';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

async function paste(page: Page, text: string) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press('ControlOrMeta+V');
}

async function typeInCell(page: Page, cell: Locator, text: string) {
  await cell.click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/** Paste a tab-separated block with a header row over `grid` from its first cell, through the mapping dialog. */
async function pasteRows(page: Page, grid: Locator, rows: string[][]) {
  await grid.locator('[data-cell="0:0"]').click();
  await paste(page, rows.map((r) => r.join('\t')).join('\r\n') + '\r\n');
  const mapping = page.getByRole('dialog', { name: 'Map pasted columns' });
  if (await mapping.isVisible().catch(() => false)) {
    await mapping.getByRole('button', { name: 'Paste rows' }).click();
    await expect(mapping).toBeHidden();
  }
  await expect(grid.locator('tbody tr')).toHaveCount(rows.length - 1);
}

async function importTable(
  editor: Locator,
  csv: string,
  file: string,
  o: { name: string; keyInput: string; mode: 'step' | 'exact' },
) {
  const tables = editor.getByTestId('part-tables');
  await tables.getByTestId('tables-csv-input').setInputFiles({
    name: file,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  const panel = tables.getByTestId('csv-import');
  await panel.getByRole('combobox', { name: 'Key input' }).selectOption(o.keyInput);
  await panel.getByRole('combobox', { name: 'Match' }).selectOption(o.mode === 'step' ? 'step' : 'exact');
  await panel.getByRole('textbox', { name: 'New table name' }).fill(o.name);
  await panel.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(tables.getByText(new RegExp(`Imported \\d+ rows into ${o.name}\\.`))).toBeVisible();
}

interface PartSpec {
  name: string;
  id: string;
  inputs: string[][];
  primitives: string[][];
  tables?: { csv: string; file: string; name: string; keyInput: string; mode: 'step' | 'exact' }[];
  /** Revolve profile as text, `r, z` per line, for the primitive at this row. */
  profile?: { row: number; text: string };
  /** Kernel weight in the test harness at this vessel (D = 4000), kg, from the case README. */
  harnessKg: number;
  save: 'Save to project' | 'Save to library';
}

async function authorPart(page: Page, spec: PartSpec) {
  const editor = await openNewPart(page);
  await editor.getByRole('textbox', { name: 'Name' }).fill(spec.name);
  await editor.getByRole('textbox', { name: 'Part id' }).fill(spec.id);
  await editor.getByRole('combobox', { name: 'Category' }).selectOption('welded-internal');
  await editor.getByRole('textbox', { name: 'Tags' }).fill('internal, reference-case');

  const inputs = editor.getByRole('grid', { name: 'Inputs' });
  await editor.getByRole('button', { name: 'Add row' }).first().click();
  await pasteRows(page, inputs, spec.inputs);

  for (const tbl of spec.tables ?? []) await importTable(editor, tbl.csv, tbl.file, tbl);

  const prims = editor.getByRole('grid', { name: 'Primitives' });
  await pasteRows(page, prims, spec.primitives);

  if (spec.profile) {
    await prims.locator(`[data-cell="${spec.profile.row}:0"]`).click();
    const profile = editor.getByTestId('profile-editor');
    await expect(profile).toBeVisible();
    await profile.getByText('Edit as text').click();
    const text = profile.getByRole('textbox', { name: /^profile/ });
    await text.fill(spec.profile.text);
    await expect(profile.getByRole('grid', { name: 'Profile points' }).locator('tbody tr')).toHaveCount(
      spec.profile.text.split('\n').length,
    );
  }

  const total = editor.getByTestId('part-total');
  await expect
    .poll(async () => parseFloat(((await total.textContent()) ?? '').replace(/[^\d.]/g, '')))
    .toBeCloseTo(spec.harnessKg, 1);
  await editor.getByRole('button', { name: spec.save }).click();
  await expect(editor.getByText(/^Saved to (this project|your library)\./)).toBeVisible();
  await editor.getByRole('button', { name: 'Close' }).click();
  await expect(editor).toBeHidden();
  await closeLibrary(page);
}

// The dome profile: 9 points on the mean surface (R + t/2) from the hole edge to the shell ID (README §2).
const DOME_PROFILE = Array.from({ length: 9 }, (_, i) => {
  const r = i === 0 ? 'd_hole/2' : `d_hole/2 + ${i}*(D - d_hole)/16`;
  return `${r}, sqrt((R + t/2)^2 - (${r})^2)`;
}).join('\n');

const DOME: PartSpec = {
  name: 'Internal dome with central hole',
  id: 'refcase-internal-dome',
  inputs: [
    ['Name', 'Unit', 'Default', 'Binds to'],
    ['D', 'mm', '2000', 'shell.ID'],
    ['R', 'mm', '6000', ''],
    ['d_hole', 'mm', '500', ''],
    ['t', 'mm', '16', ''],
    ['w_ring', 'mm', '100', ''],
    ['t_ring', 'mm', '20', ''],
  ],
  primitives: [
    ['Id', 'Kind', 'Qty', 'Parameters'],
    ['dome', 'revolve', '1', 't=t'],
    ['seat', 'annulus', '1', 'od=D; id=D - 2*w_ring; t=t_ring'],
  ],
  profile: { row: 0, text: DOME_PROFILE },
  // Harness at the part defaults (R 6000, d_hole 500) and D = 4000: Rm = 6008, radii 250 … 2000 in 218.75 steps;
  // Pappus on the 8 chords A = 12.73657 m² (exact zone 2π·6008·Δz = 12.73881 m²) × 0.016 × 7850 = 1599.71 kg,
  // seat π/4 × (4.0² − 3.8²) × 0.020 × 7850 = 192.36 kg → 1792.07 kg. The case enters R 8000 and d_hole 2000
  // on the Internals row (1399.93 kg, README §2).
  harnessKg: 1792.07,
  save: 'Save to project',
};

const PACKING: PartSpec = {
  name: 'Packing support ring and beams',
  id: 'refcase-packing-support',
  inputs: [
    ['Name', 'Unit', 'Default', 'Binds to'],
    ['D', 'mm', '2000', 'shell.ID'],
    ['w', 'mm', '60', ''],
    ['t', 'mm', '10', ''],
    ['n_beams', 'count', '2', ''],
    ['h_beam', 'mm', '150', ''],
    ['t_beam', 'mm', '10', ''],
    ['gap', 'mm', '10', ''],
  ],
  tables: [
    {
      csv: 'D (mm),w,t,n_beams,h_beam,t_beam\n0,60,10,2,150,10\n2500,80,12,3,200,12\n3500,100,16,4,250,16\n',
      file: 'ring_dims.csv',
      name: 'ring_dims',
      keyInput: 'D',
      mode: 'step',
    },
  ],
  primitives: [
    ['Id', 'Kind', 'Qty', 'Parameters'],
    ['ring', 'annulus', '1', 'od=D; id=D - 2*w; t=t'],
    ['beam', 'plate-rect', 'n_beams', 'w=D - 2*gap; h=h_beam; t=t_beam'],
  ],
  // README §3 at D = 4000 (row 3500): ring 153.89 + beams 499.89 = 653.78 kg.
  harnessKg: 653.78,
  save: 'Save to project',
};

const BREAKER: PartSpec = {
  name: 'Vortex breaker (radial blades and cover)',
  id: 'refcase-vortex-breaker',
  inputs: [
    ['Name', 'Unit', 'Default', 'Binds to'],
    ['NPS', 'none', '4', ''],
    ['n_blades', 'count', '4', ''],
    ['k_w', 'none', '2', ''],
    ['h', 'mm', '100', ''],
    ['t', 'mm', '6', ''],
  ],
  tables: [
    {
      csv: 'NPS,h,t\n4,150,6\n6,200,8\n8,250,10\n10,300,10\n',
      file: 'vb_dims.csv',
      name: 'vb_dims',
      keyInput: 'NPS',
      mode: 'exact',
    },
  ],
  primitives: [
    ['Id', 'Kind', 'Qty', 'Parameters'],
    ['blade', 'plate-rect', 'n_blades', 'w=k_w*NPS*25.4/2; h=h; t=t'],
    ['cover', 'plate-circle', '1', 'd=k_w*NPS*25.4; t=t'],
  ],
  // At the default NPS 4 (row 4: h 150, t 6): width 2 × 4 × 25.4 = 203.2; blades 4 × 0.1016 × 0.150 × 0.006 ×
  // 7850 = 2.8712 kg; cover π/4 × 0.2032² × 0.006 × 7850 = 1.5274 kg → 4.40 kg. The case enters NPS 8 on the row.
  harnessKg: 4.4,
  save: 'Save to library',
};

const C = { kind: 0, part: 3, elevation: 10, weight: 20 };

async function placeInternal(
  page: Page,
  row: number,
  partName: string,
  sizes: Readonly<Record<string, string>>,
  el: string,
) {
  const grid = page.getByRole('grid', { name: 'Internals' });
  const cell = (c: number) => grid.locator(`[data-cell="${row}:${c}"]`);
  await page.getByRole('button', { name: 'Add row' }).first().click();
  await expect(grid.locator('tbody tr')).toHaveCount(row + 1);
  await typeInCell(page, cell(C.kind), 'Listed item');
  await expect(cell(C.kind)).toHaveText('Listed item');
  await typeInCell(page, cell(C.part), partName);
  await expect(cell(C.part)).toHaveText(partName);
  // The sizes of the row are on the sheet under the table.
  const sheet = page.getByTestId('item-sheet');
  await expect(sheet.getByRole('heading', { name: `${partName}: sizes` })).toBeVisible();
  for (const [name, value] of Object.entries(sizes)) {
    if (name === 'NPS') {
      // A size called NPS is picked from the pipe sizes.
      await sheet.getByRole('combobox', { name, exact: true }).selectOption(`NPS ${value}`);
    } else {
      const box = sheet.getByRole('textbox', { name, exact: true });
      await box.fill(value);
      await box.press('Enter');
    }
    await expect(sheet.getByRole('button', { name: new RegExp(`^Undo ${name}, back`) })).toBeVisible();
  }
  await typeInCell(page, cell(C.elevation), el);
  await expect(cell(C.weight)).not.toHaveText('—');
}

const kgOf = async (loc: Locator): Promise<number> =>
  parseFloat(((await loc.textContent()) ?? '').match(/[\d,]+(\.\d+)?/)![0].replace(/,/g, ''));

test('reactor-internals-from-a-ui-authored-package', async ({ page }) => {
  test.setTimeout(120_000);
  // 1. The bare vessel R-101 from the case: 4000 ID × 24, 12 000 TL–TL, liquid 7000 mm, hydrotested full.
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Import package' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import package' });
  await importDialog.getByLabel('Package file (.tonnage.zip)').setInputFiles(await bareReactorPackage());
  await expect(importDialog.getByTestId('import-equipment')).toContainText('R-101');
  await importDialog.getByRole('button', { name: 'Import' }).click();
  await expect(importDialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Tag' })).toHaveValue('R-101');
  await page.getByRole('tab', { name: 'Internals' }).click();

  // 2. Author the three parts in the part editor (two in the project, one in the user library).
  await authorPart(page, DOME);
  await authorPart(page, PACKING);
  await authorPart(page, BREAKER);

  // 3. Place them on the Internals tab with the case's entered sizes (README "Inputs").
  await placeInternal(page, 0, DOME.name, { R: '8000', d_hole: '2000' }, '9000');
  await placeInternal(page, 1, PACKING.name, {}, '3000');
  await placeInternal(page, 2, BREAKER.name, { NPS: '8' }, '-900');
  const grid = page.getByRole('grid', { name: 'Internals' });
  // README §2–4: 1399.93, 653.78 and 26.13 kg, shown at the item rounding (1 kg).
  expect(await kgOf(grid.locator(`[data-cell="0:${C.weight}"]`))).toBeCloseTo(1400, -1);
  expect(await kgOf(grid.locator(`[data-cell="1:${C.weight}"]`))).toBeCloseTo(654, -1);
  expect(await kgOf(grid.locator(`[data-cell="2:${C.weight}"]`))).toBeCloseTo(26, 0);
  // Live panel: fabrication 41 022.36 kg (README §6), shown in tonnes.
  const fabrication = page.getByTestId('weight-fabrication').locator('dd');
  await expect(fabrication).toHaveAttribute('data-live', 'true');
  await expect(fabrication).toHaveText(/^41\.02\s*t/);

  // 4. Export the package from the app.
  await page.getByRole('button', { name: 'Package', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Export package…' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export package' });
  await exportDialog.getByRole('textbox', { name: 'Prepared by' }).fill('A. Estimator');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Export' }).click(),
  ]);
  const file = (await download.path())!;
  const pkg = readPackage(new Uint8Array(await readFile(file)));
  expect(pkg.ok).toBe(true);
  if (!pkg.ok) return;
  // Project parts travel in project.json, the library part under parts/.
  expect(pkg.package.project.scoped.parts.map((p) => p.id).sort()).toEqual([
    'refcase-internal-dome',
    'refcase-packing-support',
  ]);
  expect(pkg.package.parts.map((p) => p.id)).toEqual(['refcase-vortex-breaker']);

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

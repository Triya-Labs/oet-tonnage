// M8 R5 (ADR-0104): the drafting layer of the sketches. A quick-started drum with nozzles shows the frame,
// dimensions with units, a balloon per nozzle and the kernel's centre-of-gravity mark with its live-panel line
// (ADR-0111); a tank shows its height and diameter dimensions and its CG. Labels never overlap.
import { expect, test, type Page } from '@playwright/test';
import { tankPackage } from './tank-fixture';

async function drum(page: Page, orientation: 'Horizontal' | 'Vertical', nozzles: number) {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New equipment' });
  await dialog.getByRole('textbox', { name: 'Tag' }).fill('D-101');
  await dialog.getByRole('radio', { name: orientation }).check();
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2000');
  await dialog.getByRole('textbox', { name: /Length TL–TL/ }).fill('6000');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Nozzles' }).click();
  for (let i = 0; i < nozzles; i++) await page.getByRole('button', { name: 'Add row' }).click();
  const toggle = page.getByRole('button', { name: 'Show live panel' });
  if (await toggle.isVisible()) await toggle.click();
}

/** Boxes of every text in the sketch (balloons and dimension texts), in screen pixels. */
async function textBoxes(page: Page) {
  return page
    .getByTestId('vessel-sketch')
    .locator('text')
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { t: el.textContent, l: r.left, t0: r.top, r: r.right, b: r.bottom };
      }),
    );
}

test('horizontal-drum-sketch-has-frame-dimensions-and-balloons', async ({ page }) => {
  await drum(page, 'Horizontal', 3);
  const frame = page.getByTestId('sketch-frame').first();
  await expect(frame).toBeVisible();
  await expect(frame).toContainText('Elevation');
  await expect(frame).toContainText('D-101');
  const dims = page.getByTestId('vessel-sketch').getByTestId('sketch-dimension');
  await expect(dims).toHaveCount(3);
  await expect(dims.nth(0)).toContainText('TL–TL 6000 mm');
  await expect(dims.nth(1)).toContainText('Overall');
  await expect(dims.nth(2)).toContainText('2000 mm ID');
  const sketch = page.getByTestId('vessel-sketch');
  for (const mark of ['N1', 'N2', 'N3'])
    await expect(sketch.locator('circle + text', { hasText: mark })).toBeVisible();
  // An empty, symmetric drum: the operating CG sits on the axis at mid-length, 3000 from the left TL.
  await expect(sketch.getByTestId('sketch-cg')).toHaveCount(1);
  await expect(page.getByTestId('live-cg')).toContainText(/CG\s+3000 mm from TL/);

  const boxes = await textBoxes(page);
  expect(boxes.length).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const overlap = a.l < b.r && b.l < a.r && a.t0 < b.b && b.t0 < a.b;
      expect(overlap, `${a.t} overlaps ${b.t}`).toBe(false);
    }
});

test('vertical-vessel-sketch-dimensions-follow-the-orientation', async ({ page }) => {
  await drum(page, 'Vertical', 2);
  const dims = page.getByTestId('vessel-sketch').getByTestId('sketch-dimension');
  await expect(dims).toHaveCount(3);
  await expect(dims.nth(2)).toContainText('2000 mm ID');
  await expect(page.getByTestId('vessel-sketch').getByTestId('sketch-cg')).toHaveCount(1);
  await expect(page.getByTestId('live-cg')).toContainText('above base');
});

test('tank-sketch-has-height-and-diameter-dimensions', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Open a project file' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open a project file' });
  await dialog.getByLabel('Project file (.tonnage.zip)').setInputFiles(await tankPackage());
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  const toggle = page.getByRole('button', { name: 'Show live panel' });
  if (await toggle.isVisible()) await toggle.click();
  const sketch = page.getByTestId('tank-sketch');
  await expect(sketch.getByTestId('sketch-dimension')).toHaveCount(3);
  await expect(sketch.getByTestId('sketch-dimension').nth(2)).toContainText('ID');
  await expect(page.getByTestId('sketch-frame').first()).toContainText('Elevation');
  await expect(sketch.getByTestId('sketch-cg')).toHaveCount(1);
  await expect(page.getByTestId('live-cg')).toContainText('above base');
});

// M9 step 1a (PRD Q32, ADR-0116): editing the shell diameter carries the heads and the skirt with it in one undo
// step and says what moved; keeping only the edited size leaves a warning, so nothing is silently wrong.
import { expect, test } from '@playwright/test';
import { ELEMENT_COL, create, elementCell, newProject, openQuickStart, setCell } from './elements-builds';

test('shell-diameter-carries-heads-and-skirt', async ({ page }) => {
  await newProject(page);
  const dialog = await openQuickStart(page, null, 'C-101');
  await dialog.getByRole('textbox', { name: /Inside diameter/ }).fill('2400');
  await create(page, dialog);

  // Skirt, head, shell, head. The skirt is on its OD: 2400 + 2 × 12 = 2424.
  const grid = page.getByRole('grid', { name: 'Elements' });
  const diameters = () =>
    Promise.all([0, 1, 2, 3].map((r) => elementCell(grid, r, ELEMENT_COL.diameter).textContent()));
  expect(await diameters()).toEqual(['2424', '2400', '2400', '2400']);
  const status = page.locator('[data-ui="status"]');
  await expect(status).toContainText('0 warnings');

  await setCell(grid, page, 2, ELEMENT_COL.diameter, '3000');
  await expect(elementCell(grid, 3, ELEMENT_COL.diameter)).toHaveText('3000');
  expect(await diameters()).toEqual(['3024', '3000', '3000', '3000']);
  const notice = page.getByTestId('followed-diameters');
  await expect(notice).toContainText('Skirt (element 1) 2424 to 3024');
  await expect(notice).toContainText('(element 4) 2400 to 3000');
  await expect(status).toContainText('0 warnings');

  // Only the edited one: the old heads stay and both joints are reported.
  await notice.getByRole('button', { name: 'Change only the one I edited' }).click();
  // A reported cell also holds its message, so its size is the start of its text.
  await expect(elementCell(grid, 0, ELEMENT_COL.diameter)).toHaveText('2424');
  await expect(elementCell(grid, 1, ELEMENT_COL.diameter)).toHaveText(/^2400/);
  await expect(elementCell(grid, 2, ELEMENT_COL.diameter)).toHaveText('3000');
  await expect(elementCell(grid, 3, ELEMENT_COL.diameter)).toHaveText(/^2400.*does not fit the shell/);
  await expect(notice).toBeHidden();
  await expect(status).toContainText('2 warnings');
  await expect(elementCell(grid, 3, ELEMENT_COL.diameter)).toHaveAttribute('aria-invalid', 'true');
});

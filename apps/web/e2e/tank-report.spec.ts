// M6 item 14 (ADR-0079): a tank's weight report downloads as a PDF from the Reports menu, from the same origin
// only, with no CSP violation.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { tankWithSupportedRoof } from './tank-report-helper';

test('tank-weight-report-pdf', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  const csp: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin) external.push(r.url());
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text());
  });
  await tankWithSupportedRoof(page);

  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Weight report (PDF)', exact: true }).click(),
  ]);
  const bytes = await readFile((await dl.path())!);
  expect(dl.suggestedFilename()).toMatch(/T-201-WT-.*\.pdf$/);
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  // The tank sections and the elevation make it longer than a one-page vessel report.
  expect((bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(3);
  expect(external).toEqual([]);
  expect(csp).toEqual([]);
});

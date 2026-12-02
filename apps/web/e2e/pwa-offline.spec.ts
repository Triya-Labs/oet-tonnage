// M3 item 11: the installed app works with no network at all — vendored datasets, the lazy report chunk and the
// report fonts all come from the service worker's precache — and nothing ever leaves the app's origin.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('offline-create-equipment-and-export-pdf', async ({ page, context, baseURL }) => {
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

  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Precaching finishes after activation: wait until every lazy dataset chunk is cached.
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const keys = await caches.keys();
        const urls = (
          await Promise.all(keys.map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))
        ).flat();
        return {
          datasets: urls.some((u) => /chunk-ds-materials-/.test(u)),
          fonts: urls.filter((u) => u.endsWith('.ttf')).length,
          reports: urls.some((u) => /generate-/.test(u)),
          lab: urls.some((u) => /lab/.test(u)),
        };
      }),
    )
    .toEqual({ datasets: true, fonts: 4, reports: true, lab: false });

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Equipment' }).click();
  const quickStart = page.getByRole('dialog', { name: 'New equipment' });
  await quickStart.getByRole('textbox', { name: 'Tag' }).fill('V-201');
  await quickStart.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('weight-fabrication').locator('dd')).toHaveAttribute('data-live', 'true');

  await page.getByRole('button', { name: 'Reports' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Weight report (PDF)', exact: true }).click(),
  ]);
  const bytes = await readFile((await dl.path())!);
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await context.setOffline(false);

  expect(external).toEqual([]);
  expect(csp).toEqual([]);
});

test('static-host-headers-match-the-meta-csp', async ({ request, page }) => {
  const headers = await (await request.get('/_headers')).text();
  const meta = await (async () => {
    await page.goto('/');
    return page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  })();
  expect(headers).toContain(`Content-Security-Policy: ${meta}; frame-ancestors 'none'`);
  expect(headers).toContain('/sw.js\n  Cache-Control: no-cache');
});

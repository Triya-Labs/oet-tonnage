// A drum whose stored project still pins the saddle part of an older app version, opened again.
import { expect, type Page } from '@playwright/test';
import { create, newProject, openQuickStart } from './elements-builds';

export async function saveWithOlderSaddles(page: Page) {
  await newProject(page, 'Saved earlier');
  const dialog = await openQuickStart(page, null, 'D-101');
  await dialog.getByRole('radio', { name: 'Horizontal' }).check();
  await create(page, dialog);
  await page.getByRole('tab', { name: 'Supports' }).click();
  // Edit the stored document, as an older version would have left it, until the autosave no longer replaces it.
  await expect(page.getByText(/^Saved/)).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('tonnage');
        open.onerror = () => reject(new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('projects', 'readwrite');
          const store = tx.objectStore('projects');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const p of all.result as unknown[]) {
              const text = JSON.stringify(p).replace(
                /("partId":"builtin\.saddle-set","partVersion":")[^"]+/g,
                '$11.0.0',
              );
              store.put(JSON.parse(text) as unknown);
            }
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error('write failed'));
        };
      }),
  );
  await page.reload();
  await page.getByRole('tab', { name: 'Supports' }).click();
}

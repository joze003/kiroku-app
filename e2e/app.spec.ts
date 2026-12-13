import { expect, test } from '@playwright/test';

async function dumpDb(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(async () => {
    const request = indexedDB.open('hibi-note');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = (store: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const getAll = tx.objectStore(store).getAll();
        getAll.onsuccess = () => resolve(getAll.result as unknown[]);
        getAll.onerror = () => reject(getAll.error);
      });
    try {
      return JSON.stringify({ categories: await read('categories'), entries: await read('entries') });
    } finally {
      db.close();
    }
  });
}

test('opens without a PIN and keeps quick-list entries available offline', async ({ page, context }) => {
  await page.goto('/kiroku-app/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload();
  }
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('[data-quick-row="cat_alcohol"]')).toBeVisible();
  await expect(page.getByTestId('migrate-title')).toHaveCount(0);
  await expect(page.locator('[data-quick-row="cat_night"]')).toHaveCount(0);

  const row = page.locator('[data-quick-row="cat_alcohol"]');
  await row.getByRole('textbox').fill('ハイボール');
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await page.getByTestId('save-entry').click();
  await expect(page.locator('[data-entry]')).toContainText('ハイボール');

  const stored = await dumpDb(page);
  expect(stored).toContain('ハイボール');
  expect(stored).not.toContain('夜の記録');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-entry]')).toContainText('ハイボール');
  await context.setOffline(false);
});

test('accounts are managed as a normal secret category', async ({ page }) => {
  await page.goto('/kiroku-app/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('secret-toggle-menu').click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('tile-write-cat_accounts').click();
  await page.getByLabel('サービス名').fill('配信サービス');
  await page.getByLabel('ユーザー名').fill('stream@example.com');
  await page.getByLabel('パスワード').fill('Secret@Pass9');
  await page.getByTestId('save-entry').click();
  await expect(page.locator('[data-entry]')).toContainText('配信サービス');
  const stored = await dumpDb(page);
  expect(stored).not.toContain('Secret@Pass9');

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('secret-toggle-menu').click();
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('tile-write-cat_accounts')).toHaveCount(0);
  expect(await page.content()).not.toContain('Secret@Pass9');
});

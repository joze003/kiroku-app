import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';

async function enterPin(page: Page, pin: string): Promise<void> {
  for (const digit of pin) await page.getByTestId(`pin-${digit}`).click();
}

async function submitPin(page: Page, pin: string): Promise<void> {
  await enterPin(page, pin);
  await page.getByTestId('pin-ok').click();
}

async function dumpDb(page: Page): Promise<string> {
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
    const categories = await read('categories');
    const entries = await read('entries');
    return JSON.stringify({ categories, entries });
  });
}

test('pin lock, secret encryption, backup round-trip, and offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
  }
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await expect(page.getByTestId('lock-title')).toHaveText('暗証番号をきめてね');
  await submitPin(page, '135790');
  await expect(page.getByTestId('lock-title')).toHaveText('もう一度いれてね');
  await submitPin(page, '135791');
  await expect(page.getByTestId('pin-error')).toHaveText('あれ、一致しないよ');
  await submitPin(page, '135790');
  await submitPin(page, '135790');
  await expect(page.getByTestId('quick-cat_alcohol')).toBeVisible();
  await expect(page.getByText('さあ、残していこう')).toBeVisible();
  expect(await page.content()).not.toContain('夜の記録');
  const seeded = await dumpDb(page);
  expect(seeded).not.toContain('夜の記録');
  expect(seeded).toContain('"secret":true');

  await page.getByTestId('quick-cat_alcohol').click();
  await page.getByLabel('お酒の名前').fill('ハイボール');
  await page.getByTestId('opt-type-ハイボール').click();
  await page.getByLabel('場所').fill('家');
  await page.getByTestId('rate-rating-4').click();
  await page.getByTestId('save-entry').click();
  await expect(page.getByText('ハイボール').first()).toBeVisible();

  await page.getByTestId('quick-cat_alcohol').click();
  await expect(page.getByText('お酒を残したよ')).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('nav-timeline').click();
  await expect(page.getByText('ハイボール')).toHaveCount(2);

  await page.getByText('ハイボール').first().click();
  await expect(page.getByLabel('お酒の名前')).toHaveValue('ハイボール');
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('search').fill('はいぼーる');
  await expect(page.getByText('ハイボール').first()).toBeVisible();
  await page.getByTestId('search').fill('zzzzzz');
  await expect(page.getByText('該当する記録はないよ')).toBeVisible();

  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('quick-cat_karaoke').click();
  await page.getByLabel('曲名').fill('テストソング');
  await page.getByLabel('アーティスト').fill('テスト歌手');
  await page.getByTestId('opt-status-歌いたい').click();
  await page.getByTestId('save-entry').click();
  await page.getByTestId('open-want').click();
  await expect(page.getByText('テストソング')).toBeVisible();
  await page.getByRole('button', { name: '歌った' }).click();
  await expect(page.getByText('歌いたい曲はまだないよ')).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();

  await page.getByTestId('nav-stats').click();
  await expect(page.getByTestId('stat-week')).toHaveText('3');
  await expect(page.getByText('ハイボール').first()).toBeVisible();
  const beforeSecret = await page.getByTestId('stat-week').innerText();

  await page.getByTestId('nav-calendar').click();
  await page.locator('.daycell.today').click();
  await expect(page.getByText('ハイボール').first()).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();

  await page.getByTestId('nav-menu').click();
  await page.getByRole('button', { name: 'カテゴリ' }).click();
  await page.getByTestId('add-category').click();
  await page.locator('#cat-name').fill('コーヒー');
  await page.locator('[data-label]').fill('ドリンク');
  await page.getByTestId('save-category').click();
  await page.getByRole('button', { name: 'コーヒー' }).click();
  await page.getByTestId('add-entry').click();
  await page.getByLabel('ドリンク').fill('まめコーヒーABC');
  await page.getByTestId('save-entry').click();
  await page.getByTestId('edit-category').click();
  await page.locator('#cat-secret').check();
  await page.getByTestId('save-category').click();
  await expect(page.getByText('まめコーヒーABC')).toHaveCount(0);
  const hiddenCoffee = await dumpDb(page);
  expect(hiddenCoffee).not.toContain('まめコーヒーABC');

  await page.getByTestId('secret-toggle').click();
  await expect(page.getByText('夜の記録')).toBeVisible();
  await page.getByRole('button', { name: 'コーヒー' }).click();
  await expect(page.getByText('まめコーヒーABC')).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('quick-cat_night').click();
  await page.getByLabel('メモ').fill('ひみつメモXYZ');
  await page.getByLabel('回数').fill('2');
  await page.getByTestId('save-entry').click();
  await expect(page.getByText('ひみつメモXYZ')).toBeVisible();
  const secretDump = await dumpDb(page);
  expect(secretDump).not.toContain('ひみつメモXYZ');
  expect(secretDump).not.toContain('夜の記録');
  expect(secretDump).not.toContain('まめコーヒーABC');

  await page.getByTestId('secret-toggle').click();
  await expect(page.getByText('ひみつメモXYZ')).toHaveCount(0);
  await expect(page.getByText('夜の記録')).toHaveCount(0);
  await expect(page.getByText('まめコーヒーABC')).toHaveCount(0);
  await page.getByTestId('nav-stats').click();
  await expect(page.getByTestId('stat-week')).toHaveText(beforeSecret);
  await expect(page.getByTestId('secret-omitted')).toBeVisible();

  await page.getByTestId('nav-menu').click();
  await page.getByRole('button', { name: 'ロックと暗証番号' }).click();
  await page.getByTestId('change-pin').click();
  await submitPin(page, '135790');
  await submitPin(page, '246810');
  await submitPin(page, '246810');
  await expect(page.getByText('暗証番号を変えたよ')).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('secret-toggle').click();
  await expect(page.getByText('ひみつメモXYZ').first()).toBeVisible();
  await page.getByTestId('secret-toggle').click();

  await page.getByTestId('nav-menu').click();
  await page.getByRole('button', { name: 'バックアップ' }).click();
  await page.getByTestId('export-pass').fill('backup-phrase');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-btn').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const raw = fs.readFileSync(filePath!, 'utf8');
  expect(raw).not.toContain('ハイボール');
  expect(raw).not.toContain('ひみつメモXYZ');
  expect(raw).not.toContain('まめコーヒーABC');
  expect(raw).toContain('hibi-note-backup');

  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('lock-now').click();
  await expect(page.getByTestId('lock-title')).toHaveText('暗証番号をいれてね');
  await submitPin(page, '135790');
  await expect(page.getByTestId('pin-error')).toHaveText('あれ、ちがうみたい');
  await submitPin(page, '246810');
  await expect(page.getByTestId('quick-cat_alcohol')).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('lock-title')).toHaveText('暗証番号をいれてね');
  await page.evaluate(() => {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  await page.getByTestId('restore-open').click();
  await page.getByTestId('restore-pass').fill('backup-phrase');
  await page.getByTestId('restore-file').setInputFiles(filePath!);
  await page.getByTestId('restore-go').click();
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('lock-title')).toHaveText('あたらしい暗証番号');
  await submitPin(page, '975310');
  await submitPin(page, '975310');
  await expect(page.getByText('バックアップからもどしたよ')).toBeVisible();
  await expect(page.getByText('ハイボール').first()).toBeVisible();
  expect(await page.content()).not.toContain('ひみつメモXYZ');
  await page.getByTestId('secret-toggle').click();
  await expect(page.getByText('ひみつメモXYZ').first()).toBeVisible();
  await expect(page.getByText('まめコーヒーABC').first()).toBeVisible();

  await page.getByTestId('nav-menu').click();
  await page.getByRole('button', { name: 'ホーム画面に追加' }).click();
  await expect(page.getByRole('heading', { name: 'iPhone（Safari）' })).toBeVisible();
  await expect(page.getByText('共有ボタン')).toBeVisible();
  await page.evaluate(() => {
    location.hash = '#/';
  });
  await expect(page.getByTestId('quick-cat_alcohol')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('lock-title')).toHaveText('暗証番号をいれてね');
  await submitPin(page, '975310');
  await expect(page.getByText('ハイボール').first()).toBeVisible();
  await page.getByTestId('quick-cat_alcohol').click();
  await expect(page.getByText('お酒を残したよ')).toBeVisible();
  await page.reload();
  await submitPin(page, '975310');
  await page.getByTestId('nav-timeline').click();
  await expect(page.getByText('ハイボール')).toHaveCount(3);
  await context.setOffline(false);
});

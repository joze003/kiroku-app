import { expect, test } from '@playwright/test';

test('focuses the required field when opening a new entry', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.addEventListener('focusin', (event) => {
      const target = event.target;
      if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.id === 'fld-name') target.dataset.firstFocus = 'true';
    });
  });
  await page.getByTestId('tile-write-cat_alcohol').click();
  const field = page.getByLabel('お酒の名前');
  await expect(field).toBeFocused();
  await page.waitForTimeout(100);
  await expect(field).toHaveAttribute('data-first-focus', 'true');
});

test('saves from the quick list and opens the detail edit screen', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('[data-quick-row="cat_alcohol"]');
  await row.getByRole('textbox').fill('ハイボール');
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await expect(page.getByText('記したよ。追加で記すならこの画面で追加してね。')).toBeVisible();
  await expect(page.locator('.bar')).toHaveCSS('position', 'relative');
  await expect(page.locator('.screen > .bar')).toBeVisible();
  await expect(page.locator('.bar [data-back]')).toBeVisible();
  const chrome = await page.locator('.bar').evaluate((element) => ({
    bar: element.getBoundingClientRect().x,
    back: element.querySelector('[data-back]')!.getBoundingClientRect().x,
    topBand: getComputedStyle(document.querySelector('#app')!, '::before').content,
    topBandColor: getComputedStyle(document.querySelector('#app')!, '::before').backgroundColor,
  }));
  expect(chrome.back).toBeGreaterThan(chrome.bar + 16);
  expect(chrome.topBand).not.toBe('none');
  expect(chrome.topBandColor).not.toBe('rgba(0, 0, 0, 0)');
  await expect(page.getByLabel('お酒の名前')).toHaveValue('ハイボール');
  await expect(page.getByTestId('save-continue')).toBeVisible();
  const memo = page.getByLabel('メモ');
  const memoPosition = await memo.evaluate((element) => {
    const label = element.closest('label')!;
    return {
      labelBottom: label.querySelector('span')!.getBoundingClientRect().bottom,
      inputTop: element.getBoundingClientRect().top,
    };
  });
  expect(memoPosition.inputTop).toBeGreaterThanOrEqual(memoPosition.labelBottom);
  await memo.fill('行が増えるか確認\n'.repeat(6));
  expect(Number(await memo.evaluate((element) => getComputedStyle(element).height.replace('px', '')))).toBeGreaterThan(72);
  await page.getByTestId('save-continue').click();
  await expect(page.getByLabel('お酒の名前')).toBeFocused();
  await expect(page.getByLabel('お酒の名前')).toHaveValue('');
  await page.getByLabel('お酒の名前').fill('続けて記録');
  await page.getByTestId('save-entry').click();
  await expect(page.getByRole('button', { name: '続けて記録' })).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('.swipe-row').filter({ hasText: '続けて記録' }).locator('[data-copy-field="name"]').click();
  await expect(page.getByText('テキストをコピーしたよ')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('続けて記録');
});

test('text fields support line breaks and long text wraps in the list', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('[data-quick-row="cat_karaoke"]');
  const quickText = row.locator('textarea[data-quick-input]');
  const startingUrl = page.url();
  await quickText.fill('一行目');
  await quickText.press('Enter');
  await quickText.type('二行目');
  await expect(quickText).toHaveValue('一行目\n二行目');
  await expect(page).toHaveURL(startingUrl);
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  const title = page.getByLabel('曲名');
  await expect(title).toHaveValue('一行目\n二行目');
  await title.press('End');
  await title.press('Enter');
  await title.type('大量の文章 '.repeat(30));
  await page.getByTestId('save-entry').click();
  const saved = page.locator('.swipe-row').filter({ hasText: '一行目' });
  await expect(saved).toBeVisible();
  await expect(saved.locator('.ti')).toHaveCSS('white-space', 'pre-wrap');
  await expect(saved.locator('.ti')).toHaveCSS('-webkit-line-clamp', '4');
});

test('secret category can be unsealed and saved from its editor', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('secret-toggle-menu')).toBeVisible();
  await expect(page.getByTestId('secret-toggle')).toHaveCount(0);
  await page.getByTestId('secret-toggle-menu').click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('tile-write-cat_night').click();
  await page.getByLabel('回数').fill('2');
  await page.getByTestId('save-entry').click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByRole('button', { name: '夜の記録を編集' }).click();
  await page.getByLabel('シークレット', { exact: false }).uncheck();
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: '夜の記録を編集' })).toBeVisible();
  const stored = await page.evaluate(async () => {
    const request = indexedDB.open('hibi-note');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<{ secret: boolean; name?: string }>((resolve, reject) => {
        const tx = database.transaction('categories', 'readonly');
        const get = tx.objectStore('categories').get('cat_night');
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
    } finally {
      database.close();
    }
  });
  expect(stored.secret).toBe(false);
  expect(stored.name).toBe('夜の記録');
  const savedEntry = await page.evaluate(async () => {
    const request = indexedDB.open('hibi-note');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<{ secret: boolean; values?: Record<string, unknown> }>((resolve, reject) => {
        const tx = database.transaction('entries', 'readonly');
        const get = tx.objectStore('entries').getAll();
        get.onsuccess = () => resolve(get.result.find((entry: { categoryId: string }) => entry.categoryId === 'cat_night'));
        get.onerror = () => reject(get.error);
      });
    } finally {
      database.close();
    }
  });
  expect(savedEntry.secret).toBe(false);
  expect(savedEntry.values?.count).toBe(2);
});

test('secret and private category settings can both be turned off and saved', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('secret-toggle-menu').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByRole('button', { name: 'アカウントを編集' }).click();
  if (!(await page.getByTestId('cat-share').isChecked())) {
    await page.getByTestId('cat-share').check();
    await page.getByTestId('save-category').click();
    await page.getByRole('dialog').getByRole('button', { name: '自分だけにする' }).click();
    await page.getByRole('button', { name: 'アカウントを編集' }).click();
  }
  await page.getByLabel('シークレット', { exact: false }).uncheck();
  await page.getByTestId('cat-share').uncheck();
  await page.getByTestId('save-category').click();
  await page.getByRole('dialog').getByRole('button', { name: '共有する' }).click();
  await expect(page.getByRole('button', { name: 'アカウントを編集' })).toBeVisible();

  const stored = await page.evaluate(async () => {
    const request = indexedDB.open('hibi-note');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<{ secret: boolean; sharing?: string }>((resolve, reject) => {
        const get = database.transaction('categories', 'readonly').objectStore('categories').get('cat_accounts');
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
    } finally {
      database.close();
    }
  });
  expect(stored.secret).toBe(false);
  expect(stored.sharing).toBe('shared');
  await page.reload();
  await page.getByRole('button', { name: 'アカウントを編集' }).click();
  await expect(page.getByLabel('シークレット', { exact: false })).not.toBeChecked();
  await expect(page.getByTestId('cat-share')).not.toBeChecked();
});

test('deadline field reminds about entries due within seven days', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByTestId('add-category').click();
  await page.locator('#cat-name').fill('期限テスト');
  await page.getByTestId('add-field').click();
  const deadlineField = page.locator('.field-card').last();
  await deadlineField.locator('[data-label]').fill('期限');
  await deadlineField.locator('[data-type]').selectOption('deadline');
  await page.getByTestId('save-category').click();
  await page.getByTestId('nav-home').click();
  await page.getByRole('button', { name: '期限テストを記す' }).click();
  await page.getByLabel('メモ').fill('来週までに対応');
  const due = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 3);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  });
  await page.getByLabel('期限').fill(due);
  await page.getByTestId('save-entry').click();
  await page.getByTestId('nav-home').click();
  await expect(page.getByRole('heading', { name: '期限が近い・期限切れ' })).toBeVisible();
  await expect(page.getByRole('button', { name: /来週までに対応/ })).toBeVisible();
  await page.getByRole('button', { name: '期限テストを記す' }).click();
  await page.getByLabel('メモ').fill('期限切れ');
  const pastDue = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  });
  await page.getByLabel('期限').fill(pastDue);
  await page.getByTestId('save-entry').click();
  await page.getByTestId('nav-home').click();
  await expect(page.getByRole('button', { name: /期限切れ.*期限切れ/ })).toBeVisible();
});

test('shows and saves a select field from the quick list', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await expect(page.locator('.quick-default')).toHaveCount(0);
  await page.getByRole('button', { name: 'カラオケを編集' }).click();
  const status = page.locator('.field-card[data-fid="status"]');
  await status.locator('[data-field-toggle]').click();
  await expect(status.locator('.opt-chip').first()).toContainText('歌った');
  await status.getByRole('button', { name: '歌いたいを上へ' }).click();
  await expect(status.locator('.opt-chip').first()).toContainText('歌いたい');
  await page.locator('.color-options summary').click();
  await expect(page.locator('.color-row')).toBeVisible();
  await page.getByLabel('印の文字（1文字）').fill('歌');
  await page.getByRole('button', { name: '印の色 #E07A5F' }).click();
  await expect(page.locator('.stamp-preview')).toHaveText('歌');
  await expect(page.locator('.stamp-preview')).toHaveCSS('color', 'rgb(224, 122, 95)');
  await status.locator('[data-type]').selectOption('select-add');
  await status.locator('[data-quick]').check();
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: 'カラオケを編集' })).toBeVisible();
  const savedStamp = page.locator('.cat-line .c').nth(1);
  await expect(savedStamp).toHaveText('歌');
  await expect(savedStamp).toHaveCSS('color', 'rgb(224, 122, 95)');
  await page.evaluate(() => {
    location.hash = '#/';
  });

  const row = page.locator('[data-quick-row="cat_karaoke"]');
  await row.locator('[data-select-option="歌った"]').click();
  await row.locator('[data-select-option="歌いたい"]').click();
  await row.locator('[data-quick-input]').fill('あとで追加');
  await expect(row.locator('[data-select-option="歌った"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(row.locator('[data-select-option="歌いたい"]')).toHaveAttribute('aria-pressed', 'true');
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await expect(page.getByTestId('opt-status-歌った')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('opt-status-歌いたい')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('opt-status-あとで追加')).toHaveAttribute('aria-pressed', 'true');
});

test('collapses the category icon picker and includes the party icon', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByRole('button', { name: 'お酒を編集' }).click();
  const picker = page.locator('.icon-options');
  await expect(picker).not.toHaveAttribute('open', '');
  await expect(picker.getByRole('button', { name: '飲み会' })).toBeHidden();
  await expect(picker.getByRole('button', { name: '家電購入' })).toBeHidden();
  await expect(picker.getByRole('button', { name: 'TODO' })).toBeHidden();
  await picker.locator('summary').click();
  await picker.getByRole('button', { name: '飲み会' }).click();
  await expect(picker.locator('summary')).toContainText('飲み会');
  await page.getByTestId('save-category').click();
  await page.getByTestId('nav-home').click();
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('theme-icons').click();
  await page.getByTestId('nav-home').click();
  await expect(page.locator('[data-quick-row="cat_alcohol"] .quick-list-icon')).toHaveText('🍻');
});

test('reorders quick-list rows with a long press', async ({ page }) => {
  await page.goto('/');
  const source = page.locator('[data-quick-row="cat_event"] .quick-list-name');
  const target = page.locator('[data-quick-row="cat_alcohol"] .quick-list-name');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.quick-list-row').first()).toHaveAttribute('data-quick-row', 'cat_event');
});

test('prevents iPhone input zoom and switches quick-list stamps to emoji', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('[data-quick-row="cat_alcohol"] textarea');
  await expect(input).toHaveCSS('font-size', '16px');
  await expect(input).toHaveCSS('border-bottom-width', '0px');
  await expect(input).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('[data-quick-row="cat_alcohol"] .c')).toHaveCSS('align-self', 'center');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('theme-icons').click();
  await expect(page.getByTestId('theme-icons')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    location.hash = '#/';
  });
  await expect(page.locator('[data-quick-row="cat_alcohol"] .quick-list-icon')).toHaveText('🍺');
});

test('allows a date field to be entered from the quick list', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  const revealSecrets = page.getByTestId('secret-toggle-menu');
  if ((await revealSecrets.getAttribute('aria-pressed')) === 'false') await revealSecrets.click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByRole('button', { name: '夜の記録を編集' }).click();
  const date = page.locator('.field-card[data-fid="at"]');
  await date.locator('[data-field-toggle]').click();
  await date.locator('[data-quick]').check();
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: '夜の記録を編集' })).toBeVisible();
  await page.evaluate(() => {
    location.hash = '#/';
  });

  const row = page.locator('[data-quick-row="cat_night"]');
  const dateInput = row.locator('input[type="date"]');
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(dateInput).toHaveCSS('text-align', 'left');
  const expectedDate = await dateInput.inputValue();
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await expect(page.getByLabel('日付')).toHaveValue(expectedDate);
});

test('opens the delete confirmation immediately after a left swipe', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('[data-quick-row="cat_alcohol"]');
  await row.locator('textarea').fill('Swipe test');
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await page.getByTestId('save-entry').click();
  await page.goto('/');
  const secondRow = page.locator('[data-quick-row="cat_alcohol"]');
  await secondRow.locator('textarea').fill('Swipe test 2');
  await secondRow.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await page.getByTestId('save-entry').click();
  const entry = page.locator('[data-entry][aria-label="Swipe test"]');
  await expect(page.locator('[data-entry]')).toHaveCount(2);

  const swipeToDelete = async () => {
    const box = await entry.boundingBox();
    expect(box).not.toBeNull();
    const y = box!.y + box!.height / 2;
    await page.mouse.move(box!.x + box!.width - 60, y);
    await page.mouse.down();
    await page.mouse.move(box!.x + 30, y, { steps: 5 });
    await expect.poll(() => entry.evaluate((element) => getComputedStyle(element.closest('.swipe-row')!.querySelector('.entry-front')!).transform)).not.toBe('none');
    await page.mouse.up();
  };
  await swipeToDelete();
  await expect(page.getByRole('dialog')).toContainText('この記録をけす？');
  await page.getByTestId('delete-confirm').click();
  await expect(entry).toHaveCount(0);
  await expect(page.locator('[data-entry]')).toHaveCount(1);
});

test('confirms deletion with a single touch on iPhone-style controls', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173/kiroku-app/',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByTestId('tile-write-cat_alcohol').tap();
  await page.getByLabel('お酒の名前').fill('touch delete');
  await page.getByTestId('save-entry').tap();
  await page.locator('[data-entry]').tap();
  await page.getByTestId('delete-entry').tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByTestId('delete-confirm').tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-entry]')).toHaveCount(0);
  await context.close();
});

test('activates week and month filters with touch and keeps category add action at the bottom', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173/kiroku-app/',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.evaluate(() => {
    location.hash = '#/c/cat_alcohol';
  });
  const search = page.locator('.search-dock');
  await search.locator('summary').tap();
  const week = search.locator('[data-range="week"]');
  await week.tap();
  await expect(week).toHaveAttribute('aria-pressed', 'true');
  const month = search.locator('[data-range="month"]');
  await month.tap();
  await expect(month).toHaveAttribute('aria-pressed', 'true');
  await expect(week).toHaveAttribute('aria-pressed', 'false');

  await page.evaluate(() => {
    location.hash = '#/timeline';
  });
  const timelineSearch = page.locator('.search-dock');
  await timelineSearch.locator('summary').tap();
  const timelineWeek = timelineSearch.locator('[data-range="week"]');
  await timelineWeek.tap();
  await expect(timelineWeek).toHaveAttribute('aria-pressed', 'true');
  const timelineMonth = timelineSearch.locator('[data-range="month"]');
  await timelineMonth.tap();
  await expect(timelineMonth).toHaveAttribute('aria-pressed', 'true');
  await expect(timelineWeek).toHaveAttribute('aria-pressed', 'false');

  await page.evaluate(() => {
    location.hash = '#/categories';
  });
  const content = page.locator('.content');
  const tabs = page.locator('.tabbar');
  const addBar = page.locator('.category-add-bar');
  await expect(addBar).toBeVisible();
  const tabBox = await tabs.boundingBox();
  const addBox = await addBar.boundingBox();
  expect(tabBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(addBox!.y + addBox!.height).toBeLessThanOrEqual(tabBox!.y + 1);
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const scrolledAddBox = await addBar.boundingBox();
  expect(scrolledAddBox).not.toBeNull();
  expect(scrolledAddBox!.y + scrolledAddBox!.height).toBeLessThanOrEqual(tabBox!.y + 1);
  await context.close();
});

test('opens the matching category from its quick-list name', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-quick-row="cat_alcohol"] [data-browse-category]').click();
  await expect(page.locator('#cat-list')).toBeVisible();
  await expect(page.locator('.bar h1')).toContainText('お酒');
});

test('collapses search filters, tracks history completion, and exports CSV', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    location.hash = '#/categories/cat_alcohol';
  });
  await page.getByTestId('cat-history').check();
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: 'お酒を編集' })).toBeVisible();

  await page.evaluate(() => {
    location.hash = '#/c/cat_alcohol/new';
  });
  await page.getByLabel('お酒の名前').fill('履歴テスト');
  await page.getByTestId('save-entry').click();
  await expect(page.locator('[data-complete]')).toHaveCount(1);

  const search = page.locator('.search-dock');
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('');
  await expect(search.locator('details')).not.toHaveAttribute('open', '');
  await search.locator('summary').click();
  await search.getByRole('button', { name: '今週' }).click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 1件 / 1件');
  await search.getByRole('button', { name: '今月' }).click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 1件 / 1件');
  await search.getByTestId('search-year').selectOption(String(new Date().getFullYear()));
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 1件 / 1件');
  await search.getByRole('button', { name: '完了', exact: true }).click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 0件 / 1件');
  await search.getByRole('button', { name: '未完了', exact: true }).click();
  await page.locator('[data-complete]').click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 1件 / 1件');
  await expect(page.locator('#cat-list')).toContainText('完了項目');
  await search.locator('summary').click();
  await search.locator('[aria-label="完了状態"]').getByRole('button', { name: 'すべて', exact: true }).click();
  await expect(page.locator('[data-complete]')).toHaveAttribute('aria-pressed', 'true');

  await page.evaluate(() => {
    location.hash = '#/backup';
  });
  const downloadWait = page.waitForEvent('download');
  await page.getByTestId('export-csv').click();
  const download = await downloadWait;
  expect(download.suggestedFilename()).toMatch(/^pipinote-records-\d{8}\.csv$/);
});

test('filters using an old record year and excludes it from current date ranges', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tile-write-cat_event').click();
  await page.getByLabel('タイトル').fill('過去のイベント');
  await page.locator('[data-field="at"]').fill('2021-06-15T12:30');
  await page.getByTestId('save-entry').click();

  const search = page.locator('.search-dock');
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('');
  await search.locator('summary').click();
  await search.getByRole('button', { name: '今週' }).click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 0件 / 1件');
  await search.getByRole('button', { name: '今月' }).click();
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 0件 / 1件');
  await search.getByRole('button', { name: 'すべて', exact: true }).first().click();
  await search.getByTestId('search-year').selectOption('2021');
  await expect(search.locator('[data-testid="search-count"]')).toHaveText('絞り込み結果 1件 / 1件');
});

test('shows tabs on category editing and adds new select choices once', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await expect(page.locator('.tabbar')).toBeVisible();
  await page.getByRole('button', { name: 'カラオケを編集' }).click();
  const status = page.locator('.field-card[data-fid="status"]');
  await status.locator('[data-field-toggle]').click();
  await status.locator('[data-type]').selectOption('select-add');
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: 'カラオケを編集' })).toBeVisible();

  await page.evaluate(() => {
    location.hash = '#/';
  });
  await expect(page.getByTestId('tile-write-cat_karaoke')).toBeVisible();
  await page.getByTestId('tile-write-cat_karaoke').click();
  await expect(page.locator('.tabbar')).toBeVisible();
  await page.getByLabel('曲名').fill('動作確認');
  await page.getByTestId('opt-status-歌った').click();
  const addInput = page.getByLabel('状態に選択肢を追加');
  await addInput.fill('歌った');
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.locator('[data-select="status"] .choice')).toHaveCount(2);
  await addInput.fill('歌い直した');
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByTestId('opt-status-歌い直した')).toHaveAttribute('aria-pressed', 'true');
  const choicesBox = await page.locator('[data-select="status"]').boundingBox();
  const controlsBox = await page.locator('.select-add-controls').boundingBox();
  const addInputBox = await addInput.boundingBox();
  const addButtonBox = await page.getByRole('button', { name: '追加', exact: true }).boundingBox();
  expect(choicesBox).not.toBeNull();
  expect(controlsBox).not.toBeNull();
  expect(addInputBox).not.toBeNull();
  expect(addButtonBox).not.toBeNull();
  expect(controlsBox!.y).toBeGreaterThanOrEqual(choicesBox!.y + choicesBox!.height - 1);
  expect(Math.abs(addInputBox!.y - addButtonBox!.y)).toBeLessThan(2);
  await page.getByTestId('save-entry').click();
  await expect(page.locator('.bar h1')).toContainText('カラオケ');

  await page.evaluate(() => {
    location.hash = '#/categories';
  });
  await expect(page.locator('.bar h1')).toHaveText('カテゴリ編集');
  await expect(page.locator('.list')).toBeVisible();
  await page.getByRole('button', { name: 'カラオケを編集' }).click();
  const savedStatus = page.locator('.field-card[data-fid="status"]');
  await savedStatus.locator('[data-field-toggle]').click();
  await expect(savedStatus.locator('.opt-chip')).toContainText(['歌った', '歌いたい', '歌い直した']);
});

test('links a recorded URL in the entry list', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('[data-quick-row="cat_alcohol"]');
  await row.locator('textarea').fill('https://example.com');
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '追加で記す' })).toBeVisible();
  await page.getByTestId('save-entry').click();
  const link = page.locator('[data-entry] a[href="https://example.com"]');
  await expect(link).toHaveText('https://example.com');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('keeps global search docked above the tabs and uses icons instead of category seals', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-view').click();
  await expect(page.getByTestId('global-search')).toBeVisible();
  await expect(page.locator('.search-dock')).toContainText('すべての記録');
  await page.getByTestId('global-search').fill('存在しない記録');
  await expect(page.getByTestId('global-search-count')).toHaveText('検索結果 0件');
  const dock = await page.locator('.search-dock').boundingBox();
  const tabs = await page.locator('.tabbar').boundingBox();
  expect(dock).not.toBeNull();
  expect(tabs).not.toBeNull();
  expect(dock!.y + dock!.height).toBeLessThanOrEqual(tabs!.y + 1);
  await expect(page.locator('.mast [data-back]')).toHaveCount(0);

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('theme-icons').click();
  await page.evaluate(() => {
    location.hash = '#/view';
  });
  await expect(page.locator('.quick-list-row')).toHaveCount(0);
  await expect(page.locator('.seal').first()).toHaveText('🍺');
  await page.evaluate(() => {
    location.hash = '#/c/cat_alcohol';
  });
  await expect(page.locator('.search-dock [data-testid="search"]')).toBeVisible();
});

test('keeps the header outside the scroll area on every screen', async ({ page }) => {
  await page.goto('/');
  const routes = [
    '#/',
    '#/view',
    '#/timeline',
    '#/timeline/fav',
    '#/calendar',
    '#/calendar/2026-12-13',
    '#/stats',
    '#/menu',
    '#/categories',
    '#/categories/new',
    '#/categories/cat_alcohol',
    '#/backup',
    '#/install',
    '#/security',
    '#/sync',
    '#/join/ABCD2345',
    '#/c/cat_alcohol',
    '#/c/cat_alcohol/new',
    '#/want',
    '#/c/cat_accounts',
  ];
  for (const route of routes) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, route);
    const header = page.locator('.screen > .mast, .screen > .bar').first();
    await expect(header).toBeVisible();
    await expect(page.locator('.screen > .tabbar')).toBeVisible();
    const before = await header.boundingBox();
    const content = page.locator('.content');
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.content');
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    const after = await header.boundingBox();
    const contentBox = await content.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(contentBox).not.toBeNull();
    expect(after!.y).toBe(before!.y);
    expect(before!.y).toBeLessThan(80);
    expect(contentBox!.y).toBeGreaterThanOrEqual(after!.y + after!.height - 1);
  }
});

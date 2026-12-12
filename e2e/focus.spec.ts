import { expect, test } from '@playwright/test';

test('focuses the required field when opening a new entry', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.addEventListener('focusin', (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.id === 'fld-name') target.dataset.firstFocus = 'true';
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
  await expect(page.getByRole('heading', { name: '直す' })).toBeVisible();
  await expect(page.getByLabel('お酒の名前')).toHaveValue('ハイボール');
});

test('shows and saves a select field from the quick list', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'カテゴリ編集' }).click();
  await page.getByRole('button', { name: 'カラオケを編集' }).click();
  const status = page.locator('.field-card[data-fid="status"]');
  await status.locator('[data-field-toggle]').click();
  await status.locator('[data-quick]').check();
  await page.getByTestId('save-category').click();
  await expect(page.getByRole('button', { name: 'カラオケを編集' })).toBeVisible();
  await page.evaluate(() => {
    location.hash = '#/';
  });

  const row = page.locator('[data-quick-row="cat_karaoke"]');
  await row.locator('[data-select-option="歌った"]').click();
  await row.getByRole('button', { name: '記す' }).click();
  await expect(page.getByRole('heading', { name: '直す' })).toBeVisible();
  await expect(page.getByTestId('opt-status-歌った')).toHaveAttribute('aria-pressed', 'true');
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
  const input = page.locator('[data-quick-row="cat_alcohol"] input');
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

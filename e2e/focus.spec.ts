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

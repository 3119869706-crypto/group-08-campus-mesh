import { expect, test } from '@playwright/test'

test('二课页：加载活动列表并进入页面', async ({ page }) => {
  await page.goto('/activities')
  await expect(page.getByRole('heading', { name: '二课活动' })).toBeVisible()
  await expect(page.locator('.cat-item').first()).toBeVisible()
  await expect(page.locator('.category-filter')).toHaveCount(7)
})

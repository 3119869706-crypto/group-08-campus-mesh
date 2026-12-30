import { expect, test } from '@playwright/test'

test('日程页：手动添加课程并显示在课程管理中', async ({ page }) => {
  await page.goto('/schedule')
  await expect(page.getByRole('heading', { name: '我的日程' })).toBeVisible()
  await page.getByRole('button', { name: '手动添加课程' }).click()
  await page.getByPlaceholder('例如：高等数学').fill('高等数学（工学类）')
  await page.getByRole('button', { name: '添加课程', exact: true }).click()
  await expect(page.getByText('高等数学（工学类）').first()).toBeVisible()
})

test('日程页：从二课加入活动', async ({ page }) => {
  await page.goto('/activities')
  const add = page.locator('.schedule-btn').first()
  if (await add.isDisabled()) test.skip()
  await add.click()
  await expect(add).toHaveText('已加入日程')
  await page.goto('/schedule')
  await expect(page.getByText('已加入的活动')).toBeVisible()
  await expect(page.locator('.side-card').filter({ hasText: '已加入的活动' }).locator('.manage-item').first()).toBeVisible()
})

import { expect, test } from '@playwright/test'

test('AI 人设库：新建人设并设为当前', async ({ page }) => {
  await page.goto('/ai')
  await expect(page.getByRole('heading', { name: 'AI 人设库' })).toBeVisible()
  await expect(page.locator('.persona-item')).toHaveCount(10)
  await page.getByRole('button', { name: '＋ 新建人设' }).click()
  const name = `E2E 人设 ${Date.now()}`
  await page.getByPlaceholder('例如：论文导师').fill(name)
  await page.getByPlaceholder('描述这个人设的身份、语气、回答原则…').fill('你是 E2E 测试人设，只回答测试问题。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText(name).first()).toBeVisible()
  await expect(page.locator('.persona-item')).toHaveCount(11)
})

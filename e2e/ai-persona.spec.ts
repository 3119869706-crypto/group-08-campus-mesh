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

test('AI 技能库：新建自定义技能', async ({ page }) => {
  await page.goto('/ai')
  await expect(page.getByRole('heading', { name: 'AI 技能库' })).toBeVisible()
  await expect(page.locator('.skill-item')).toHaveCount(3)
  await page.getByRole('button', { name: '＋ 新建技能' }).click()
  const label = `E2E 技能 ${Date.now()}`
  await page.getByPlaceholder('例如：面试问答').fill(label)
  await page.getByPlaceholder('例如：按 STAR 结构优化回答').fill('按 STAR 结构优化')
  await page.getByPlaceholder('告诉模型这个技能要做什么、输出格式与约束…').fill('用 STAR 结构重写用户回答。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.locator('.skill-item')).toHaveCount(4)
  await expect(page.getByText(label).first()).toBeVisible()
})

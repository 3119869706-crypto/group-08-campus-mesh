import { expect, test } from '@playwright/test'

test('匿名校园墙：发帖后出现在信息流', async ({ page }) => {
  const content = `E2E 校园墙 ${Date.now()}`
  await page.goto('/wall')
  await expect(page.getByRole('heading', { name: '发布到校园墙' })).toBeVisible()
  await page.getByPlaceholder('说点什么吧……（系统会自动转义，无法注入脚本）').fill(content)
  await page.getByRole('button', { name: '发布', exact: true }).click()
  await expect(page.getByText(content).first()).toBeVisible()
})

test('匿名身份：刷新后保持稳定', async ({ page }) => {
  await page.goto('/wall')
  const hash = await page.locator('.avatar').first().getAttribute('title')
  expect(hash).toBeTruthy()
  await page.reload()
  const after = await page.locator('.avatar').first().getAttribute('title')
  expect(after).toBe(hash)
})
